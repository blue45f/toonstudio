// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AI_BENCHMARK_DATASET } from "./ai-benchmark-data";
import { COLLAB_BENCHMARK_DATASET } from "./collab-benchmark-data";
import {
  DOMAIN_BENCHMARK_NAV_ITEMS,
  resolveDomainNavPath,
} from "./domain-peer-benchmark-types";
import { EXTENDED_ENGINE_METRICS } from "./extended-engine-metrics-data";
import { MARKET_BENCHMARK_DATASET } from "./market-benchmark-data";
import { VIRTUAL_OFFICE_BENCHMARK_DATASET } from "./virtual-office-benchmark-data";

import {
  AiToolsBenchmarkPage,
  CollabToolsBenchmarkPage,
  MarketToolsBenchmarkPage,
  VirtualOfficeBenchmarkPage,
} from "@/domains/showcase/public/domain-tools-benchmarks";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/u;

const ALL_DATASETS = [
  AI_BENCHMARK_DATASET,
  COLLAB_BENCHMARK_DATASET,
  MARKET_BENCHMARK_DATASET,
  VIRTUAL_OFFICE_BENCHMARK_DATASET,
] as const;

const PAGE_CASES = [
  {
    name: "AI",
    path: "/about/technology/ai-benchmarks",
    dataset: AI_BENCHMARK_DATASET,
    Page: AiToolsBenchmarkPage,
    pageTestId: "ai-tools-benchmark-page",
    defaultPeers: ["tooning-plus-ai", "gentoon", "plotr-ai", "adobe-firefly"],
    altPresetId: "image-control-trio",
    altPeers: ["midjourney-niji", "comfyui-controlnet", "adobe-firefly"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Collab",
    path: "/about/technology/collab-benchmarks",
    dataset: COLLAB_BENCHMARK_DATASET,
    Page: CollabToolsBenchmarkPage,
    pageTestId: "collab-tools-benchmark-page",
    defaultPeers: ["creco", "figma", "frame-io", "shotgrid-kitsu"],
    altPresetId: "webtoon-team-stack",
    altPeers: ["creco", "notion-plotr", "google-drive"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Market",
    path: "/about/technology/market-benchmarks",
    dataset: MARKET_BENCHMARK_DATASET,
    Page: MarketToolsBenchmarkPage,
    pageTestId: "market-tools-benchmark-page",
    defaultPeers: ["acon3d", "csp-assets", "snaptoon-warehouse", "vroid-hub"],
    altPresetId: "indie-and-cc0",
    altPeers: ["booth", "vroid-hub", "poly-haven"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "VirtualOffice",
    path: "/about/technology/virtual-office-benchmarks",
    dataset: VIRTUAL_OFFICE_BENCHMARK_DATASET,
    Page: VirtualOfficeBenchmarkPage,
    pageTestId: "virtual-office-benchmark-page",
    defaultPeers: ["gather", "zep", "sowork", "figjam-miro"],
    altPresetId: "presence-vs-voice",
    altPeers: ["gather", "zep", "discord-huddle"],
    optionalPeerId: "toonstudio",
  },
] as const;

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("4-domain peer-to-peer benchmark data integrity & craft hygiene", () => {
  it("verifies every cited codebase evidence path exists on disk across all 4 datasets and 6 engine metrics", () => {
    for (const dataset of ALL_DATASETS) {
      expect(dataset.presets.length).toBeGreaterThanOrEqual(3);
      expect(dataset.insights.length).toBeGreaterThanOrEqual(2);
      for (const insight of dataset.insights) {
        expect(insight.evidencePaths.length).toBeGreaterThan(0);
        for (const repoPath of insight.evidencePaths) {
          expect(existsSync(path.join(REPO_ROOT, repoPath)), `${dataset.id}: ${repoPath}`).toBe(true);
        }
      }
      for (const service of dataset.services) {
        for (const axis of dataset.axes) {
          const score = service.scores[axis.id];
          expect(score, `${dataset.id}:${service.id}:${axis.id}`).toBeGreaterThanOrEqual(0);
          expect(score, `${dataset.id}:${service.id}:${axis.id}`).toBeLessThanOrEqual(5);
        }
      }
    }

    expect(EXTENDED_ENGINE_METRICS).toHaveLength(6);
    for (const metric of EXTENDED_ENGINE_METRICS) {
      expect(metric.evidencePaths.length).toBeGreaterThan(0);
      for (const repoPath of metric.evidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, repoPath)), `${metric.id}: ${repoPath}`).toBe(true);
      }
    }
  });

  it("keeps every newly created source module <= 450 lines and free of anti-slop patterns", () => {
    const newFiles = [
      "apps/web/src/domains/marketing/components/domain-peer-benchmark-types.ts",
      "apps/web/src/domains/marketing/components/domain-peer-benchmark.css",
      "apps/web/src/domains/marketing/components/extended-engine-metrics-data.ts",
      "apps/web/src/domains/marketing/components/DomainPeerGroupedBarSvg.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerChartSection.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerDirectorySection.tsx",
      "apps/web/src/domains/marketing/components/ExtendedEngineMetricsSection.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerBenchmarkDeck.tsx",
      "apps/web/src/domains/marketing/components/ai-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/ai-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/collab-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/market-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/virtual-office-benchmark-data.ts",
      "apps/web/src/domains/marketing/public/domain-peer-benchmark.ts",
      "apps/web/src/domains/showcase/AiToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/CollabToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/MarketToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/VirtualOfficeBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/public/domain-tools-benchmarks.ts",
    ];
    for (const relPath of newFiles) {
      const source = readFileSync(path.join(REPO_ROOT, relPath), "utf8");
      const lines = source.split("\n").length;
      expect(lines, `${relPath} (${lines} lines)`).toBeLessThanOrEqual(450);
      expect(source, relPath).not.toMatch(/\bSparkles\b|bg-clip-text|transition-all|backdrop-blur|animate-(?:pulse|ping|bounce)/u);
      expect(source, relPath).not.toMatch(/:\s*any\b/u);
    }
  });

  it("exposes cross-navigation links to all 5 dedicated peer benchmark routes plus the hub", () => {
    const paths = DOMAIN_BENCHMARK_NAV_ITEMS.map((item) => resolveDomainNavPath(item.slug));
    expect(paths).toEqual([
      "/about/technology/benchmarks",
      "/about/technology/3d-benchmarks",
      "/about/technology/ai-benchmarks",
      "/about/technology/collab-benchmarks",
      "/about/technology/market-benchmarks",
      "/about/technology/virtual-office-benchmarks",
    ]);
  });
});

describe("4 dedicated peer-to-peer benchmark pages rendering, interaction & accessibility", () => {
  it.each(PAGE_CASES)(
    "$name page renders default real-competitor peer preset, SVG accessibility, honesty banner, and 6 extended metrics",
    ({ path: routePath, dataset, Page, pageTestId, defaultPeers, altPresetId, altPeers, optionalPeerId }) => {
      render(
        <MemoryRouter initialEntries={[routePath]}>
          <Page />
        </MemoryRouter>,
      );

      const prefix = dataset.testIdPrefix;
      expect(screen.getByTestId(pageTestId)).toBeTruthy();

      // Default preset compares real competitors head-to-head without forcing ToonStudio
      const slotTray = screen.getByTestId(`${prefix}-selected-slots`);
      for (const peerId of defaultPeers) {
        expect(within(slotTray).getByTestId(`${prefix}-slot-${peerId}`)).toBeTruthy();
      }
      expect(within(slotTray).queryByTestId(`${prefix}-slot-${optionalPeerId}`)).toBeNull();

      // Accessible inline SVG grouped bar chart
      const svg = screen.getByTestId(`${prefix}-peer-svg`);
      expect(svg.getAttribute("viewBox")).toBeTruthy();
      expect(svg.getAttribute("role")).toBe("img");
      const descId = svg.getAttribute("aria-describedby");
      expect(descId).toBeTruthy();
      expect(svg.querySelector("title")?.textContent).toBeTruthy();
      expect(svg.querySelector("desc")?.textContent).toBeTruthy();
      expect(document.getElementById(descId!)).toBeTruthy();

      // Honesty banner & Current vs Target self-position boundary
      expect(screen.getByTestId(`${prefix}-honesty-banner`).textContent).toContain("0~5");
      expect(screen.getByTestId(`${prefix}-self-position-section`).textContent).toContain("현재 구현 (Current)");
      expect(screen.getByTestId(`${prefix}-self-position-section`).textContent).toContain("향후 목표 (Target)");

      // Cross-nav links mark current page and link to sibling 3d-benchmarks + hub
      const crossNav = screen.getByTestId("domain-benchmark-cross-nav");
      expect(within(crossNav).getByTestId("domain-cross-nav-3d").getAttribute("href")).toBe(
        "/about/technology/3d-benchmarks",
      );
      expect(within(crossNav).getByTestId("domain-cross-nav-hub").getAttribute("href")).toBe(
        "/about/technology/benchmarks",
      );

      // Switch preset
      fireEvent.click(screen.getByTestId(`${prefix}-preset-${altPresetId}`));
      for (const peerId of altPeers) {
        expect(screen.getByTestId(`${prefix}-slot-${peerId}`)).toBeTruthy();
      }

      // Add optional peer (now 4 peers), then remove two down to min-2 lock
      fireEvent.click(screen.getByTestId(`${prefix}-toggle-compare-${optionalPeerId}`));
      expect(screen.getByTestId(`${prefix}-slot-${optionalPeerId}`)).toBeTruthy();

      fireEvent.click(screen.getByTestId(`${prefix}-remove-${altPeers[0]}`));
      expect(screen.queryByTestId(`${prefix}-slot-${altPeers[0]}`)).toBeNull();

      fireEvent.click(screen.getByTestId(`${prefix}-remove-${altPeers[1]}`));
      expect(screen.queryByTestId(`${prefix}-slot-${altPeers[1]}`)).toBeNull();
      // Only 2 peers remain, so remove buttons are locked
      expect(screen.queryByTestId(`${prefix}-remove-${optionalPeerId}`)).toBeNull();

      // Extended engine & infrastructure 6 metrics present
      const metricsSection = screen.getByTestId("extended-engine-metrics-section");
      expect(within(metricsSection).getByTestId("engine-metric-card-layer-tile-cache")).toBeTruthy();
      expect(within(metricsSection).getByTestId("engine-metric-card-postprocess-filter-compute")).toBeTruthy();
      expect(within(metricsSection).getByTestId("engine-metric-card-multi-device-crdt-sync")).toBeTruthy();
      expect(within(metricsSection).getByTestId("engine-metric-card-file-format-interchange")).toBeTruthy();
      expect(within(metricsSection).getByTestId("engine-metric-card-gpu-vram-ktx2-budget").textContent).toContain("21.66 GiB");
      expect(within(metricsSection).getByTestId("engine-metric-card-gpu-vram-ktx2-budget").textContent).toContain("5.41 GiB");
      expect(within(metricsSection).getByTestId("engine-metric-card-shader-compile-drawcall-budget").textContent).toContain("<= 8");
    },
  );

  it("filters extended engine metrics by Measured / Contract / Target honesty status and supports directory search reset", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/ai-benchmarks"]}>
        <AiToolsBenchmarkPage />
      </MemoryRouter>,
    );

    // Filter to Measured only (1 card: gpu-vram-ktx2-budget)
    fireEvent.click(screen.getByTestId("engine-metric-filter-measured"));
    expect(screen.getByTestId("engine-metric-card-gpu-vram-ktx2-budget")).toBeTruthy();
    expect(screen.queryByTestId("engine-metric-card-layer-tile-cache")).toBeNull();

    // Back to All 6
    fireEvent.click(screen.getByTestId("engine-metric-filter-all"));
    expect(screen.getByTestId("engine-metric-count").textContent).toContain("6 / 6");

    // Directory search empty state & reset
    const search = screen.getByTestId("ai-peer-search-input");
    fireEvent.change(search, { target: { value: "nonexistent-tool-xyz" } });
    expect(screen.getByTestId("ai-peer-empty-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ai-peer-reset-filters"));
    expect(screen.getByTestId("ai-peer-service-card-tripo-meshy").textContent).toContain("내부");
  });

  it.each(PAGE_CASES)(
    "$name page renders zero Korean characters in EN locale and keeps min-h-11 hit targets",
    ({ path: routePath, Page, pageTestId }) => {
      render(
        <MemoryRouter initialEntries={[routePath]}>
          <Page localeOverride="en" />
        </MemoryRouter>,
      );

      const root = screen.getByTestId(pageTestId);
      expect(HANGUL.test(root.textContent ?? "")).toBe(false);

      const buttons = root.querySelectorAll("button");
      expect(buttons.length).toBeGreaterThan(8);
      for (const button of buttons) {
        expect(button.className, button.textContent ?? "button").toContain("min-h-11");
      }
      const navLinks = screen.getByTestId("domain-benchmark-cross-nav").querySelectorAll("a");
      expect(navLinks.length).toBe(6);
      for (const link of navLinks) {
        expect(link.className, link.textContent ?? "nav-link").toContain("min-h-11");
      }
    },
  );
});
