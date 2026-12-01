// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ECOSYSTEM_BENCHMARK_SITES,
  ECOSYSTEM_CATEGORIES,
  ECOSYSTEM_RADAR_AXES,
  ECOSYSTEM_STATUS_LABELS,
  EPISODE_PIPELINE_STAGES,
  P2P_GPU_COMPARISON_ENTRIES,
  PIPELINE_HEATMAP_ROWS,
  TOONSTUDIO_RADAR_SCORES,
  buildEcosystemRadarPolygon,
  computeEcosystemRadarGeometry,
  getSitesByCategory,
} from "./ecosystem-benchmark-data";
import { EcosystemBenchmarkVisualDeck } from "./EcosystemBenchmarkVisualDeck";
import { EXCLUSIVE_CAPABILITY_ITEMS } from "./exclusive-capabilities-data";
import { ExclusiveCapabilitiesPage } from "./ExclusiveCapabilitiesPage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const SHOWCASE_DIR = path.join(REPO_ROOT, "apps/web/src/domains/showcase");
const HANGUL_RE = /[\uAC00-\uD7A3]/u;

const REQUIRED_OFFICIAL_DOMAINS = [
  "clipstudio.net",
  "procreate.com",
  "adobe.com/products/photoshop",
  "escapemotions.com/products/rebelle",
  "blender.org",
  "ibispaint.com",
  "plotr.studio",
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
  "github.com/exo-explore/exo",
] as const;

afterEach(() => {
  cleanup();
});

describe("생태계 25개 검증 벤치마킹 사이트 데이터 정합성 & 정직성 계약", () => {
  it("5개 영역 25개 사이트가 중복 없이 등록되고 검증된 공식 HTTPS URL과 실존 코드 근거를 가진다", () => {
    expect(ECOSYSTEM_BENCHMARK_SITES).toHaveLength(25);
    expect(ECOSYSTEM_CATEGORIES).toHaveLength(6);
    expect(getSitesByCategory("drawing-desktop")).toHaveLength(6);
    expect(getSitesByCategory("webtoon-saas")).toHaveLength(5);
    expect(getSitesByCategory("virtual-office")).toHaveLength(5);
    expect(getSitesByCategory("spatial-3d-ai")).toHaveLength(4);
    expect(getSitesByCategory("p2p-remote-gpu")).toHaveLength(5);

    const ids = new Set<string>();
    const domains = new Set<string>();

    for (const entry of ECOSYSTEM_BENCHMARK_SITES) {
      expect(ids.has(entry.id), `duplicate id: ${entry.id}`).toBe(false);
      ids.add(entry.id);
      domains.add(entry.officialDomain);

      expect(entry.officialUrl).toMatch(/^https:\/\//u);
      expect(existsSync(path.join(REPO_ROOT, entry.evidencePath)), entry.evidencePath).toBe(true);
      expect(entry.competitorStrength.ko.length).toBeGreaterThan(10);
      expect(entry.webtoonGap.ko.length).toBeGreaterThan(10);
      expect(entry.toonstudioResponse.ko.length).toBeGreaterThan(10);
      expect(HANGUL_RE.test(entry.competitorStrength.en), entry.id).toBe(false);
      expect(HANGUL_RE.test(entry.webtoonGap.en), entry.id).toBe(false);
      expect(HANGUL_RE.test(entry.toonstudioResponse.en), entry.id).toBe(false);
    }

    for (const domain of REQUIRED_OFFICIAL_DOMAINS) {
      expect(domains.has(domain), `missing official domain: ${domain}`).toBe(true);
    }
  });

  it("현재 구현 · 전환/확장 중 · 타사 강점 · 향후 목표 4종 상태를 분리하고 과장·슬롭·라인 초과가 없다", () => {
    expect(Object.keys(ECOSYSTEM_STATUS_LABELS)).toEqual([
      "current",
      "in-progress",
      "competitor-strength",
      "target",
    ]);
    expect(ECOSYSTEM_BENCHMARK_SITES.some((s) => s.toonstudioStatus === "current")).toBe(true);
    expect(ECOSYSTEM_BENCHMARK_SITES.some((s) => s.toonstudioStatus === "in-progress")).toBe(true);
    expect(ECOSYSTEM_BENCHMARK_SITES.some((s) => s.toonstudioStatus === "target")).toBe(true);

    const pts = computeEcosystemRadarGeometry(TOONSTUDIO_RADAR_SCORES);
    expect(pts).toHaveLength(6);
    expect(buildEcosystemRadarPolygon(pts).split(" ")).toHaveLength(6);
    expect(ECOSYSTEM_RADAR_AXES).toHaveLength(6);
    expect(EPISODE_PIPELINE_STAGES).toHaveLength(8);
    expect(PIPELINE_HEATMAP_ROWS).toHaveLength(5);
    expect(P2P_GPU_COMPARISON_ENTRIES).toHaveLength(5);

    const productionFiles = [
      ["ecosystem-benchmark-data.ts", 550],
      ["ecosystem-pipeline-and-gpu-data.ts", 650],
      ["EcosystemBenchmarkCharts.tsx", 600],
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
      expect(source, fileName).not.toMatch(/from-purple|via-violet|blur-3xl|backdrop-blur|transition-all/u);
      expect(source, fileName).not.toMatch(/:\s*any\b/u);
    }
  });
});

describe("EcosystemBenchmarkVisualDeck — 4대 인터랙티브 SVG · WAI-ARIA 탭 · 필터", () => {
  it("4개 탭패널을 DOM에 마운트 유지하고 Arrow/Home/End 키보드 이동 및 aria-live 요약을 갱신한다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <EcosystemBenchmarkVisualDeck locale="ko" />
      </MemoryRouter>,
    );

    const tabRadar = screen.getByTestId("ecosystem-deck-tab-radar");
    const tabPipeline = screen.getByTestId("ecosystem-deck-tab-pipeline");
    const tabP2p = screen.getByTestId("ecosystem-deck-tab-p2p-gpu");
    const tabBoard = screen.getByTestId("ecosystem-deck-tab-site-board");

    expect(tabRadar.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("ecosystem-deck-panel-radar").hidden).toBe(false);
    expect(screen.getByTestId("ecosystem-deck-panel-pipeline").hidden).toBe(true);
    expect(screen.getByTestId("ecosystem-deck-panel-p2p-gpu").hidden).toBe(true);
    expect(screen.getByTestId("ecosystem-deck-panel-site-board").hidden).toBe(true);

    // ArrowRight -> pipeline
    tabRadar.focus();
    fireEvent.keyDown(tabRadar, { key: "ArrowRight" });
    expect(tabPipeline.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabPipeline);
    expect(screen.getByTestId("ecosystem-deck-panel-pipeline").hidden).toBe(false);
    expect(screen.getByTestId("ecosystem-deck-live-summary").textContent).toContain("8단계 파이프라인");

    // End -> site-board
    fireEvent.keyDown(tabPipeline, { key: "End" });
    expect(tabBoard.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabBoard);
    expect(screen.getByTestId("ecosystem-deck-panel-site-board").hidden).toBe(false);

    // ArrowLeft -> p2p-gpu
    fireEvent.keyDown(tabBoard, { key: "ArrowLeft" });
    expect(tabP2p.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabP2p);

    // Home -> radar
    fireEvent.keyDown(tabP2p, { key: "Home" });
    expect(tabRadar.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabRadar);
  });

  it("4대 SVG 시각화(role=img) 렌더링, 6축 레이더 중첩 토글, 파이프라인 셀 인스펙터, 25개 사이트 필터가 정확히 동작한다", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/benchmarks"]}>
        <EcosystemBenchmarkVisualDeck locale="ko" />
      </MemoryRouter>,
    );

    // 1) 6축 레이더 SVG & 경쟁사 중첩 토글
    const radarSvg = screen.getByTestId("ecosystem-radar-svg");
    expect(radarSvg.getAttribute("role")).toBe("img");
    expect(radarSvg.getAttribute("aria-label")).toContain("6축");
    expect(screen.getByTestId("ecosystem-radar-polygon-toonstudio")).toBeTruthy();
    expect(screen.getByTestId("ecosystem-radar-polygon-competitor")).toBeTruthy();

    fireEvent.click(screen.getByTestId("ecosystem-radar-preset-creco"));
    expect(radarSvg.getAttribute("data-selected-site")).toBe("creco");
    expect(screen.getByTestId("ecosystem-radar-site-summary").textContent).toContain("creco.so");

    fireEvent.change(screen.getByTestId("ecosystem-radar-select"), {
      target: { value: "exo" },
    });
    expect(radarSvg.getAttribute("data-selected-site")).toBe("exo");
    expect(screen.getByTestId("ecosystem-radar-site-summary").textContent).toContain("github.com/exo-explore/exo");

    // 2) 8단계 파이프라인 히트맵 SVG & 셀 클릭 인스펙터
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-pipeline"));
    const pipelineSvg = screen.getByTestId("ecosystem-pipeline-svg");
    expect(pipelineSvg.getAttribute("role")).toBe("img");
    fireEvent.click(screen.getByTestId("pipeline-cell-csp-row-review"));
    expect(screen.getByTestId("ecosystem-pipeline-inspector").textContent).toContain("단절·파일 왕복");

    // 3) P2P GPU 3축 비교 SVG
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-p2p-gpu"));
    const p2pSvg = screen.getByTestId("ecosystem-p2p-svg");
    expect(p2pSvg.getAttribute("role")).toBe("img");
    expect(screen.getByTestId("p2p-row-toonstudio-p2p")).toBeTruthy();
    expect(screen.getByTestId("ecosystem-p2p-view").textContent).toContain("월 기본 크레딧 안전핀");

    // 4) 25개 검증 사이트 보드 카테고리/상태 필터 & 교차 링크
    fireEvent.click(screen.getByTestId("ecosystem-deck-tab-site-board"));
    const board = screen.getByTestId("ecosystem-board-view");
    expect(within(board).getAllByTestId(/^ecosystem-site-card-/u)).toHaveLength(25);

    fireEvent.click(screen.getByTestId("ecosystem-category-webtoon-saas"));
    expect(within(board).getAllByTestId(/^ecosystem-site-card-/u)).toHaveLength(5);
    expect(screen.getByTestId("ecosystem-site-url-plotr").getAttribute("href")).toBe("https://plotr.studio");

    fireEvent.click(screen.getByTestId("ecosystem-category-p2p-remote-gpu"));
    expect(within(board).getAllByTestId(/^ecosystem-site-card-/u)).toHaveLength(5);
    fireEvent.click(screen.getByTestId("ecosystem-status-filter-target"));
    expect(within(board).getAllByTestId(/^ecosystem-site-card-/u)).toHaveLength(2);

    expect(screen.getByTestId("ecosystem-link-infrastructure").getAttribute("href")).toBe("/about/technology/infrastructure");
    expect(screen.getByTestId("ecosystem-link-devices").getAttribute("href")).toBe("/devices");
    expect(screen.getByTestId("ecosystem-link-guides").getAttribute("href")).toBe("/about/technology/guides");
  });

  it("영어 로케일에서 한글 잔류 0건과 모든 버튼/링크 min-h-11 터치 타깃을 만족한다", () => {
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

describe("ExclusiveCapabilitiesPage — 경쟁사 없는 ToonStudio 독자 기술 전용 페이지", () => {
  it("독자 4계층 아키텍처 SVG, 전 항목 실존 근거 경로, 도메인/상태 필터, 영문 무누출과 min-h-11을 검증한다", () => {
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

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("경쟁사에는 없는 ToonStudio 독자 기술");
    expect(screen.getByTestId("exclusive-architecture-svg").getAttribute("role")).toBe("img");
    expect(screen.getAllByTestId(/^exclusive-card-/u)).toHaveLength(EXCLUSIVE_CAPABILITY_ITEMS.length);

    fireEvent.click(screen.getByTestId("exclusive-domain-collab-p2p"));
    expect(screen.getAllByTestId(/^exclusive-card-/u)).toHaveLength(2);

    fireEvent.click(screen.getByTestId("exclusive-status-target"));
    expect(screen.getByTestId("exclusive-empty-state")).toBeTruthy();

    fireEvent.click(screen.getByTestId("exclusive-reset-filters"));
    expect(screen.getAllByTestId(/^exclusive-card-/u)).toHaveLength(EXCLUSIVE_CAPABILITY_ITEMS.length);

    for (const el of container.querySelectorAll("button, a[href]")) {
      expect(el.className, el.textContent ?? "control").toContain("min-h-11");
    }

    rerender(
      <MemoryRouter initialEntries={["/about/technology/exclusive-capabilities"]}>
        <ExclusiveCapabilitiesPage localeOverride="en" />
      </MemoryRouter>,
    );
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
  });
});
