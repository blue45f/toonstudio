// @vitest-environment jsdom
/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AI_BENCHMARK_DATASET } from "./ai-benchmark-data";
import { AUTOMATION_BENCHMARK_DATASET } from "./automation-benchmark-data";
import { COLLAB_BENCHMARK_DATASET } from "./collab-benchmark-data";
import {
  DOMAIN_BENCHMARK_NAV_ITEMS,
  resolveDomainNavPath,
  toggleDomainSelection,
} from "./domain-peer-benchmark-types";
import { EXTENDED_ENGINE_METRICS } from "./extended-engine-metrics-data";
import { LETTERING_BENCHMARK_DATASET } from "./lettering-benchmark-data";
import { MARKET_BENCHMARK_DATASET } from "./market-benchmark-data";
import { MONETIZATION_BENCHMARK_DATASET } from "./monetization-benchmark-data";
import { PUBLISH_BENCHMARK_DATASET } from "./publish-benchmark-data";
import { RUNTIME_BENCHMARK_DATASET } from "./runtime-benchmark-data";
import { STORY_BENCHMARK_DATASET } from "./story-benchmark-data";
import { VIRTUAL_OFFICE_BENCHMARK_DATASET } from "./virtual-office-benchmark-data";

import {
  AiToolsBenchmarkPage,
  AutomationToolsBenchmarkPage,
  CollabToolsBenchmarkPage,
  LetteringToolsBenchmarkPage,
  MarketToolsBenchmarkPage,
  MonetizationToolsBenchmarkPage,
  PublishToolsBenchmarkPage,
  RuntimeToolsBenchmarkPage,
  StoryToolsBenchmarkPage,
  VirtualOfficeBenchmarkPage,
} from "@/domains/showcase/public/domain-tools-benchmarks";
import { useI18n } from "@/shared/lib/i18n";
import { openPageExtras } from "@/shared/components/scene/page-extras.test-support";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/u;

/** 메뉴를 열어 이름이 같은 켜고 끄는 항목을 누른다. */
function choose(trigger: string, item: string): void {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(trigger) }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: item }));
}

const ALL_DATASETS = [
  AI_BENCHMARK_DATASET,
  COLLAB_BENCHMARK_DATASET,
  MARKET_BENCHMARK_DATASET,
  VIRTUAL_OFFICE_BENCHMARK_DATASET,
  STORY_BENCHMARK_DATASET,
  LETTERING_BENCHMARK_DATASET,
  PUBLISH_BENCHMARK_DATASET,
  RUNTIME_BENCHMARK_DATASET,
  MONETIZATION_BENCHMARK_DATASET,
  AUTOMATION_BENCHMARK_DATASET,
] as const;

const PAGE_CASES = [
  {
    name: "AI",
    path: "/about/technology/ai-benchmarks",
    dataset: AI_BENCHMARK_DATASET,
    Page: AiToolsBenchmarkPage,
    pageTestId: "ai-tools-benchmark-page",
    defaultPeers: ["tooning-plus-ai", "gentoon", "clip-studio-ai", "adobe-firefly"],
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
    altPeers: ["creco", "google-drive"],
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
  {
    name: "Story",
    path: "/about/technology/story-benchmarks",
    dataset: STORY_BENCHMARK_DATASET,
    Page: StoryToolsBenchmarkPage,
    pageTestId: "story-tools-benchmark-page",
    defaultPeers: ["plottr", "campfire-writing", "scrivener", "boords"],
    altPresetId: "worldbuilding-trio",
    altPeers: ["world-anvil", "campfire-writing", "obsidian"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Lettering",
    path: "/about/technology/lettering-benchmarks",
    dataset: LETTERING_BENCHMARK_DATASET,
    Page: LetteringToolsBenchmarkPage,
    pageTestId: "lettering-tools-benchmark-page",
    defaultPeers: ["clip-studio-lettering", "photoshop-type", "indesign-typeset", "affinity-designer"],
    altPresetId: "webtoon-speed-trio",
    altPeers: ["clip-studio-lettering", "medibang-paint", "procreate-text"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Publish",
    path: "/about/technology/publish-benchmarks",
    dataset: PUBLISH_BENCHMARK_DATASET,
    Page: PublishToolsBenchmarkPage,
    pageTestId: "publish-tools-benchmark-page",
    defaultPeers: ["croppy-slicer", "csp-webtoon-preview", "photoshop-slice", "c2pa-credentials"],
    altPresetId: "platform-delivery-trio",
    altPeers: ["croppy-slicer", "platform-uploaders", "notion-qa-sheet"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Runtime",
    path: "/about/technology/runtime-benchmarks",
    dataset: RUNTIME_BENCHMARK_DATASET,
    Page: RuntimeToolsBenchmarkPage,
    pageTestId: "runtime-tools-benchmark-page",
    defaultPeers: ["csp-native", "procreate-metal", "photopea-web", "blender-native"],
    altPresetId: "mobile-companion-vs-self",
    altPeers: ["procreate-metal", "krita-native", "ibispaint-mobile", "toonstudio"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Monetization",
    path: "/about/technology/monetization-benchmarks",
    dataset: MONETIZATION_BENCHMARK_DATASET,
    Page: MonetizationToolsBenchmarkPage,
    pageTestId: "monetization-tools-benchmark-page",
    defaultPeers: ["postype", "patreon", "pixiv-fanbox", "gumroad"],
    altPresetId: "asset-and-serial-four",
    altPeers: ["acon3d-seller", "booth-pm", "webtoon-canvas", "gumroad"],
    optionalPeerId: "toonstudio",
  },
  {
    name: "Automation",
    path: "/about/technology/automation-benchmarks",
    dataset: AUTOMATION_BENCHMARK_DATASET,
    Page: AutomationToolsBenchmarkPage,
    pageTestId: "automation-tools-benchmark-page",
    defaultPeers: ["tooning-ai-auto", "dashtoon-studio", "lore-machine", "csp-auto-action"],
    altPresetId: "storyboard-autopilot-trio",
    altPeers: ["comic-ai", "lore-machine", "storyboard-hero"],
    optionalPeerId: "toonstudio",
  },
] as const;

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("10-domain peer-to-peer benchmark data integrity & craft hygiene", () => {
  it("AI·협업 데이터셋의 서비스 수와 각 비교 조합의 서비스 참조를 유지한다", () => {
    expect(AI_BENCHMARK_DATASET.services).toHaveLength(8);
    expect(COLLAB_BENCHMARK_DATASET.services).toHaveLength(6);
    for (const dataset of [AI_BENCHMARK_DATASET, COLLAB_BENCHMARK_DATASET]) {
      const ids = new Set(dataset.services.map((service) => service.id));
      for (const preset of dataset.presets) {
        expect(new Set(preset.serviceIds).size).toBeGreaterThanOrEqual(2);
        expect(preset.serviceIds.every((id) => ids.has(id))).toBe(true);
      }
    }
  });

  it("verifies every cited codebase evidence path exists on disk across all 10 datasets and 6 engine metrics", () => {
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

  it("자동화 비교는 편집기에서 실제로 쓰는 오토 액션만 배치 매크로의 근거로 든다", () => {
    const self = AUTOMATION_BENCHMARK_DATASET.services.find((service) => service.isSelfPosition);
    const evidence = AUTOMATION_BENCHMARK_DATASET.insights.flatMap((insight) => insight.evidencePaths);
    expect(evidence).toContain("apps/web/src/domains/creator/workspace/auto-actions-controller.ts");
    expect(JSON.stringify([
      AUTOMATION_BENCHMARK_DATASET.selfPositionIntro,
      AUTOMATION_BENCHMARK_DATASET.selfPositionPoints,
      AUTOMATION_BENCHMARK_DATASET.insights,
      self,
    ])).not.toMatch(/조건부|스펙트럼|conditional|spectrum/iu);
    // 명령 9종을 여러 페이지에 적용하는 도구다. 액션 생태계를 갖춘 CSP와 같은 "업계 기준"으로 적지 않는다.
    expect(self?.scores["deterministic-macro"]).toBe(3);
  });

  it("keeps every source module <= 450 lines and free of anti-slop patterns and raw hex colors", () => {
    const checkedFiles = [
      "apps/web/src/domains/marketing/components/domain-peer-benchmark-types.ts",
      "apps/web/src/domains/marketing/components/domain-peer-benchmark.css",
      "apps/web/src/domains/marketing/components/domain-peer-radar.css",
      "apps/web/src/domains/marketing/components/extended-engine-metrics-data.ts",
      "apps/web/src/domains/marketing/components/DomainPeerGroupedBarSvg.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerRadarChart.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerChartSection.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerDirectorySection.tsx",
      "apps/web/src/domains/marketing/components/ExtendedEngineMetricsSection.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerBenchmarkDeck.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerDetails.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerIntro.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerScoreTable.tsx",
      "apps/web/src/domains/marketing/components/DomainPeerSlotShape.tsx",
      "apps/web/src/domains/marketing/components/domain-peer-score-summary.ts",
      "apps/web/src/domains/marketing/components/three-d-benchmark-dataset.ts",
      "apps/web/src/domains/showcase/PeerBenchmarkPage.tsx",
      "apps/web/src/domains/marketing/components/ai-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/ai-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/collab-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/market-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/virtual-office-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/story-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/story-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/lettering-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/lettering-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/publish-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/publish-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/runtime-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/runtime-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/monetization-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/monetization-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/automation-benchmark-services-data.ts",
      "apps/web/src/domains/marketing/components/automation-benchmark-data.ts",
      "apps/web/src/domains/marketing/public/domain-peer-benchmark.ts",
      "apps/web/src/domains/showcase/AiToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/AutomationToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/CollabToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/LetteringToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/MarketToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/MonetizationToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/PublishToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/RuntimeToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/StoryToolsBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/VirtualOfficeBenchmarkPage.tsx",
      "apps/web/src/domains/showcase/public/domain-tools-benchmarks.ts",
    ];
    for (const relPath of checkedFiles) {
      const source = readFileSync(path.join(REPO_ROOT, relPath), "utf8");
      const lines = source.split("\n").length;
      expect(lines, `${relPath} (${lines} lines)`).toBeLessThanOrEqual(450);
      expect(source, relPath).not.toMatch(/\bSparkles\b|bg-clip-text|transition-all|backdrop-blur|animate-(?:pulse|ping|bounce)/u);
      expect(source, relPath).not.toMatch(/:\s*any\b/u);
      expect(source, relPath).not.toMatch(/3D\s*셰이퍼|나노\s*바나나|nano[-_]?banana/iu); // naming-hygiene-allow-test
    }
  });

  it("exposes cross-navigation links to all 11 dedicated peer benchmark routes plus the hub", () => {
    const paths = DOMAIN_BENCHMARK_NAV_ITEMS.map((item) => resolveDomainNavPath(item.slug));
    expect(paths).toEqual([
      "/about/technology/benchmarks",
      "/about/technology/3d-benchmarks",
      "/about/technology/ai-benchmarks",
      "/about/technology/story-benchmarks",
      "/about/technology/lettering-benchmarks",
      "/about/technology/collab-benchmarks",
      "/about/technology/publish-benchmarks",
      "/about/technology/runtime-benchmarks",
      "/about/technology/market-benchmarks",
      "/about/technology/monetization-benchmarks",
      "/about/technology/automation-benchmarks",
      "/about/technology/virtual-office-benchmarks",
    ]);
  });
});

describe("10 dedicated peer-to-peer benchmark pages rendering, radar chart & accessibility", () => {
  it.each(PAGE_CASES)(
    "$name page renders default real-competitor preset, radar + bar SVGs, honesty banner and 6 engine metrics",
    async ({ path: routePath, dataset, Page, pageTestId, defaultPeers, altPresetId, altPeers, optionalPeerId }) => {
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

      // 레이더가 먼저 보이고, 모양을 바꾸면 막대도 함께 나온다
      expect(screen.getByTestId(`${prefix}-peer-radar-svg`)).toBeTruthy();
      choose("그래프 모양: 레이더", "둘 다");
      for (const svgId of [`${prefix}-peer-svg`, `${prefix}-peer-radar-svg`]) {
        const svg = screen.getByTestId(svgId);
        expect(svg.getAttribute("viewBox")).toBeTruthy();
        expect(svg.getAttribute("role")).toBe("img");
        const descId = svg.getAttribute("aria-describedby");
        expect(descId).toBeTruthy();
        expect(svg.querySelector("title")?.textContent).toBeTruthy();
        expect(svg.querySelector("desc")?.textContent).toBeTruthy();
        expect(document.getElementById(descId!)?.querySelectorAll("li")).toHaveLength(dataset.axes.length);
      }

      // Honesty banner & Current vs Target self-position boundary
      await openPageExtras();
      expect(screen.getByTestId(`${prefix}-honesty-banner`).textContent).toContain("0~5");
      expect(screen.getByTestId(`${prefix}-self-position-section`).textContent).toContain("현재 구현 (Current)");
      expect(screen.getByTestId(`${prefix}-self-position-section`).textContent).toContain("향후 목표 (Target)");

      // 이웃 비교 화면으로 가는 이름표
      const title = screen.getByRole("heading", { level: 1 }).textContent ?? "";
      expect(title.length).toBeLessThanOrEqual(10);
      fireEvent.keyDown(screen.getByRole("button", { name: `${title}, 서비스 비교` }), { key: "Enter" });
      const links = screen.getAllByRole("menuitem");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(DOMAIN_BENCHMARK_NAV_ITEMS.map((item) => resolveDomainNavPath(item.slug)));
      expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual([routePath]);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

      // Switch preset
      const altPreset = dataset.presets.find((preset) => preset.id === altPresetId);
      choose("추천", altPreset?.label.ko ?? "");
      for (const peerId of altPeers) {
        expect(screen.getByTestId(`${prefix}-slot-${peerId}`)).toBeTruthy();
      }

      // Ensure optional peer is selected (toggle in if not already in altPeers), then trim down to min-2 lock
      if (!altPeers.includes(optionalPeerId as never)) {
        if (altPeers.length >= 4) {
          fireEvent.click(within(screen.getByTestId(`${prefix}-slot-${altPeers[0]}`)).getByRole("button"));
          fireEvent.click(screen.getByTestId(`${prefix}-remove-${altPeers[0]}`));
        }
        fireEvent.click(screen.getByTestId(`${prefix}-toggle-compare-${optionalPeerId}`));
      }
      expect(screen.getByTestId(`${prefix}-slot-${optionalPeerId}`)).toBeTruthy();

      // Extended engine & infrastructure 6 metrics present
      const metricsSection = screen.getByTestId("extended-engine-metrics-section");
      expect(within(metricsSection).getByTestId("engine-metric-card-gpu-vram-ktx2-budget").textContent).toContain("21.66 GiB");
      expect(within(metricsSection).getByTestId("engine-metric-card-shader-compile-drawcall-budget").textContent).toContain("<= 8");
    },
  );

  it("supports interactive radar peer spotlight, axis readout, and Radar/Bars view switching", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/story-benchmarks"]}>
        <StoryToolsBenchmarkPage />
      </MemoryRouter>,
    );

    const prefix = "story-peer";
    // 이름줄을 누르면 그 서비스만 또렷해진다
    const plottr = within(screen.getByTestId(`${prefix}-slot-plottr`)).getByRole("button", { name: /^Plottr, 평균/u });
    fireEvent.click(plottr);
    expect(plottr.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId(`${prefix}-radar-polygon-plottr`).getAttribute("data-spotlight")).toBe("true");

    // 축을 누르면 항목 점수가 나온다
    fireEvent.click(screen.getByTestId(`${prefix}-radar-axis-beat-timeline`));
    expect(screen.getByTestId(`${prefix}-radar-readout`).textContent).toContain("Plottr 5/5");

    // 키보드로는 메뉴에서 같은 항목을 끈다
    choose("항목별 점수", STORY_BENCHMARK_DATASET.axes[0]?.label.ko ?? "");
    expect(screen.getByTestId(`${prefix}-radar-readout`).textContent).toBe("");

    fireEvent.click(plottr);
    expect(screen.getByTestId(`${prefix}-radar-polygon-plottr`).getAttribute("data-spotlight")).toBe("false");

    choose("그래프 모양: 레이더", "막대");
    expect(screen.getByTestId(`${prefix}-peer-svg`)).toBeTruthy();
    expect(screen.queryByTestId(`${prefix}-peer-radar-svg`)).toBeNull();

    choose("그래프 모양: 막대", "둘 다");
    expect(screen.getByTestId(`${prefix}-peer-radar-svg`)).toBeTruthy();
    expect(screen.getByTestId(`${prefix}-peer-svg`)).toBeTruthy();

    choose("그래프 모양: 둘 다", "레이더");
    expect(screen.getByTestId(`${prefix}-peer-radar-svg`)).toBeTruthy();
    expect(screen.queryByTestId(`${prefix}-peer-svg`)).toBeNull();
  });

  it("고른 서비스는 2~4개를 지키고, 다 차면 가장 먼저 고른 것과 바꾼다", () => {
    expect(toggleDomainSelection(["a", "b"], "b")).toEqual({ nextIds: ["a", "b"], event: "min-locked" });
    expect(toggleDomainSelection(["a", "b"], "c")).toEqual({ nextIds: ["a", "b", "c"], event: "added" });
    expect(toggleDomainSelection(["a", "b", "c"], "b")).toEqual({ nextIds: ["a", "c"], event: "removed" });
    expect(toggleDomainSelection(["a", "b", "c", "d"], "e")).toEqual({ nextIds: ["b", "c", "d", "e"], event: "added", replacedId: "a" });
  });

  it("filters extended engine metrics by Measured / Contract / Target honesty status and supports directory search reset", () => {
    render(
      <MemoryRouter initialEntries={["/about/technology/ai-benchmarks"]}>
        <AiToolsBenchmarkPage />
      </MemoryRouter>,
    );

    choose("확인 수준", "실측 (Measured)");
    expect(screen.getByTestId("engine-metric-card-gpu-vram-ktx2-budget")).toBeTruthy();
    expect(screen.queryByTestId("engine-metric-card-layer-tile-cache")).toBeNull();

    choose("확인 수준", "전체");
    expect(screen.getByTestId("engine-metric-count").textContent).toBe("6개");

    const search = screen.getByTestId("ai-peer-search-input");
    fireEvent.change(search, { target: { value: "nonexistent-tool-xyz" } });
    expect(screen.getByTestId("ai-peer-empty-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ai-peer-reset-filters"));
    expect(document.activeElement).toBe(search);
    expect(screen.getByTestId("ai-peer-service-card-tripo-meshy").textContent).toContain("내부");
  });

  it.each(PAGE_CASES)(
    "$name page renders zero Korean characters in EN locale and keeps 44px hit targets",
    ({ path: routePath, Page, pageTestId }) => {
      render(
        <MemoryRouter initialEntries={[routePath]}>
          <Page localeOverride="en" />
        </MemoryRouter>,
      );

      const root = screen.getByTestId(pageTestId);
      expect(HANGUL.test(root.textContent ?? "")).toBe(false);

      const own = root.querySelectorAll("button:not(.more-menu__trigger):not([class*='scene-']):not([class*='page-extras'])");
      expect(own.length).toBeGreaterThan(8);
      for (const button of own) {
        expect(button.className, button.getAttribute("aria-label") ?? "button").toMatch(/\b(?:min-h-1[12]|size-11)\b/u);
      }
      fireEvent.keyDown(screen.getByRole("button", { name: /, Service comparisons$/u }), { key: "Enter" });
      const links = screen.getAllByRole("menuitem");
      expect(links).toHaveLength(12);
      for (const link of links) expect(HANGUL.test(link.textContent ?? "")).toBe(false);
    },
  );
});
