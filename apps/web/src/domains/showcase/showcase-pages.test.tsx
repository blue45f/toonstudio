// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BENCHMARK_HEATMAP_LEGEND,
  BENCHMARK_SVG_PIGMENTS,
  COMPETITOR_IDS,
  HEAD_TO_HEAD_PROFILES,
  WORKFLOW_ENVIRONMENTS,
  buildRadarPolygonPoints,
  computeRadarGeometry,
  computeRadarRingPath,
} from "./benchmark-visual-matrix-data";
import { BenchmarkVisualMatrixSection } from "./BenchmarkVisualMatrixSection";
import {
  BENCHMARK_AXES,
  BENCHMARK_DEVICE_CARDS,
  BENCHMARK_PERSONAS,
  BENCHMARK_STATUS_COVERAGE_SCORE,
  BENCHMARK_TOOLS,
  STUDIO_BENCHMARK_SNAPSHOT,
  computeToolAverageCoverageIndex,
  getBenchmarkAxesByCategory,
  getToolAxisCoverageScore,
} from "./competitor-benchmark-data";
import {
  AI_HARNESS_PILLARS,
  NEXTGEN_CHROME_API_SPECS,
  REMOTION_CODE_RECIPES,
  TECH_ARCHITECTURE_CARDS,
  TECH_SHOWCASE_READING_GUIDE,
  probeBrowserNextGenWebApis,
} from "./modern-tech-showcase-data";
import {
  installSpeculationRulesOnce,
  startSafeViewTransition,
} from "./web-platform-enhancer";
import { StudioCompetitorBenchmarkPage } from "./StudioCompetitorBenchmarkPage";
import { MARKET_UPDATE_PRODUCTS } from "./studio-market-update-brief";
import { ToonStudioTechShowcasePage } from "./ToonStudioTechShowcasePage";

import { useI18n } from "@/shared/lib/i18n";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");

const REQUIRED_SHOWCASE_SPRITES = [
  "/assets/studio/vibrant-sprites/emblem-benchmark.webp",
  "/assets/studio/vibrant-sprites/emblem-tech-lab.webp",
  "/assets/studio/vibrant-sprites/tech-remotion.webp",
  "/assets/studio/vibrant-sprites/tech-webgpu.webp",
  ...BENCHMARK_DEVICE_CARDS.map((card) => card.spritePath),
] as const;

describe("Showcase data contracts & sprite assets", () => {
  it("verifies all referenced vibrant sprite WebP assets exist on disk", () => {
    for (const spriteUrl of REQUIRED_SHOWCASE_SPRITES) {
      const diskPath = path.join(REPO_ROOT, "apps/web/public", spriteUrl.replace(/^\//u, ""));
      expect(existsSync(diskPath), spriteUrl).toBe(true);
    }
  });

  it("maintains 7 tools, 9 axes (preserving legacy 7 + 2 new), 4 personas, and honest 2026-11 benchmark metadata", () => {
    expect(STUDIO_BENCHMARK_SNAPSHOT).toBe("2026-11");
    expect(BENCHMARK_TOOLS.map((tool) => tool.id)).toEqual([
      "toonstudio",
      "csp",
      "procreate",
      "photoshop",
      "rebelle7",
      "blender",
      "ibispaint",
    ]);
    expect(BENCHMARK_AXES).toHaveLength(9);
    expect(BENCHMARK_AXES.map((axis) => axis.id)).toEqual([
      "install-device",
      "drawing-pigment",
      "scene3d-vrm",
      "webtoon-animatic",
      "collab-local-db",
      "rights-delivery",
      "pricing-interop",
      "brush-tactile-perf",
      "nondestructive-assist",
    ]);
    expect(BENCHMARK_PERSONAS).toHaveLength(4);
    expect(BENCHMARK_DEVICE_CARDS).toHaveLength(6);

    for (const axis of BENCHMARK_AXES) {
      for (const tool of BENCHMARK_TOOLS) {
        expect(axis.cells[tool.id].badge.ko.length).toBeGreaterThan(0);
        expect(axis.cells[tool.id].badge.en.length).toBeGreaterThan(0);
      }
    }
  });

  it("keeps market update brief honest with live:false proposals, consistent 해요체 Korean copy, and zero EN Hangul", () => {
    const csp = MARKET_UPDATE_PRODUCTS.find((product) => product.id === "clip-studio-paint");
    const legacyHead = csp?.responses.find((item) => item.id === "legacy-head-scale");
    const headPaint = csp?.responses.find((item) => item.id === "head-paint-guides");
    expect(legacyHead?.live).toBe(true);
    expect(headPaint?.live).toBe(true);
    expect(legacyHead?.detail.ko).not.toContain("아직 제안");
    expect(legacyHead?.detail.en).not.toContain("stays a proposal");

    const proposals = MARKET_UPDATE_PRODUCTS.flatMap((product) =>
      product.responses.filter((item) => item.live !== true),
    );
    expect(proposals.length).toBeGreaterThanOrEqual(4);

    for (const product of MARKET_UPDATE_PRODUCTS) {
      for (const note of product.notes) {
        expect(note.sourceLabel.en, note.id).not.toMatch(/[\uAC00-\uD7A3]/u);
        for (const highlight of note.highlights) {
          expect(highlight.en, `${note.id}:en`).not.toMatch(/[\uAC00-\uD7A3]/u);
          expect(highlight.ko, `${note.id}:ko`).not.toMatch(/(?:합니다|됩니다|다)\.(?:\s|$)/u);
        }
      }
      for (const response of product.responses) {
        expect(response.title.en, `${response.id}:title:en`).not.toMatch(/[\uAC00-\uD7A3]/u);
        expect(response.detail.en, `${response.id}:detail:en`).not.toMatch(/[\uAC00-\uD7A3]/u);
        expect(response.detail.ko, `${response.id}:detail:ko`).not.toMatch(/(?:합니다|됩니다|다)\.(?:\s|$)/u);
      }
    }
  });

  it("exposes 8 architecture cards, Remotion recipes, AI harness pillars, and 8 Chrome APIs", () => {
    expect(TECH_ARCHITECTURE_CARDS).toHaveLength(8);
    expect(REMOTION_CODE_RECIPES.length).toBeGreaterThanOrEqual(3);
    expect(AI_HARNESS_PILLARS.length).toBeGreaterThanOrEqual(6);
    expect(NEXTGEN_CHROME_API_SPECS).toHaveLength(8);
  });
});

describe("Next-gen Chrome Web API enhancer & probe", () => {
  afterEach(() => {
    document.head.querySelectorAll("script[data-toonstudio-speculation]").forEach((node) => node.remove());
  });

  it("probes full next-gen support vs safe baseline fallback deterministically", () => {
    const full = probeBrowserNextGenWebApis({
      windowObj: {
        EyeDropper: function EyeDropper() {},
        PressureObserver: function PressureObserver() {},
        AudioContext: function AudioContext() {},
        viewport: { segments: [{}, {}] },
        matchMedia: () => ({ matches: false }),
      },
      documentObj: { startViewTransition: () => ({}) },
      navigatorObj: {
        gpu: {},
        storage: { getDirectory: () => Promise.resolve({}) },
        hid: {},
        requestMIDIAccess: () => Promise.resolve({}),
        getGamepads: () => [],
        xr: {},
        hardwareConcurrency: 12,
        maxTouchPoints: 5,
      },
      cssSupports: () => true,
      scriptSupports: () => true,
      popoverSupported: true,
    });

    expect(full.supportedCount).toBe(8);
    expect(full.totalCount).toBe(8);
    expect(full.readinessTier).toBe("nextgen-ready");
    expect(full.hardware.cores).toBe(12);
    expect(full.hardware.computePressure).toBe(true);
    expect(full.hardware.viewportSegments).toBe(true);

    const baseline = probeBrowserNextGenWebApis({
      windowObj: { matchMedia: (query) => ({ matches: query.includes("reduced-motion") }) },
      documentObj: {},
      navigatorObj: { maxTouchPoints: 0 },
      cssSupports: () => false,
      scriptSupports: () => false,
      popoverSupported: false,
    });

    expect(baseline.supportedCount).toBe(0);
    expect(baseline.readinessTier).toBe("baseline");
    expect(baseline.hardware.prefersReducedMotion).toBe(true);
  });

  it("uses View Transitions when supported and respects reduced-motion / fallback safely", () => {
    const update = vi.fn();
    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return { finished: Promise.resolve() };
    });

    const supported = startSafeViewTransition(update, {
      doc: { startViewTransition },
      win: { matchMedia: () => ({ matches: false }) as MediaQueryList },
    });
    expect(supported).toEqual({ usedViewTransition: true, reason: "view-transition" });
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);

    const reducedUpdate = vi.fn();
    const reduced = startSafeViewTransition(reducedUpdate, {
      doc: { startViewTransition },
      win: { matchMedia: (q) => ({ matches: q.includes("reduced-motion") }) as MediaQueryList },
    });
    expect(reduced).toEqual({ usedViewTransition: false, reason: "reduced-motion" });
    expect(reducedUpdate).toHaveBeenCalledTimes(1);

    const fallbackUpdate = vi.fn();
    const unsupported = startSafeViewTransition(fallbackUpdate, {
      doc: {},
      win: { matchMedia: () => ({ matches: false }) as MediaQueryList },
    });
    expect(unsupported).toEqual({ usedViewTransition: false, reason: "unsupported" });
    expect(fallbackUpdate).toHaveBeenCalledTimes(1);
  });

  it("installs Speculation Rules once idempotently and skips cleanly when unsupported", () => {
    const unsupported = installSpeculationRulesOnce({
      doc: document,
      scriptSupports: () => false,
    });
    expect(unsupported.installed).toBe(false);
    expect(unsupported.status).toBe("unsupported");

    const first = installSpeculationRulesOnce({
      doc: document,
      scriptSupports: (type) => type === "speculationrules",
    });
    expect(first.installed).toBe(true);
    expect(first.status).toBe("installed");

    const second = installSpeculationRulesOnce({
      doc: document,
      scriptSupports: (type) => type === "speculationrules",
    });
    expect(second.installed).toBe(true);
    expect(second.status).toBe("already-installed");
    expect(document.head.querySelectorAll("script[data-toonstudio-speculation]").length).toBe(1);
  });
});

describe("StudioCompetitorBenchmarkPage (/compare/studio)", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows one dot plot of 9 axes x 7 tools, keeps lagging axes visible, and opens evidence on a dot", () => {
    render(
      <MemoryRouter initialEntries={["/compare/studio"]}>
        <StudioCompetitorBenchmarkPage />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("studio-benchmark-page");
    // 이 화면은 DOM이 커서 역할(role) 조회 대신 선택자로 찾는다.
    expect(root.querySelector("h1")?.textContent).toBe("도구 비교");
    expect(screen.queryByTestId("benchmark-top-coverage-chart")).toBeNull();
    const plot = screen.getByTestId("benchmark-dot-plot");
    expect(plot.textContent ?? "").not.toMatch(/\/100/u);
    for (const axis of BENCHMARK_AXES) {
      const row = screen.getByTestId(`benchmark-dot-row-${axis.id}`);
      expect(row.querySelectorAll("[data-tool]")).toHaveLength(BENCHMARK_TOOLS.length);
      const own = BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells.toonstudio.status];
      const lagging = BENCHMARK_TOOLS.some((tool) => BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells[tool.id].status] > own);
      expect(row.getAttribute("data-behind")).toBe(String(lagging));
    }
    expect(plot.querySelectorAll('[data-behind="true"]').length).toBeGreaterThan(0);

    // 파일 경로는 닫힌 근거 접기 안에만 있다.
    const codeSource = within(screen.getByTestId("benchmark-dot-detail")).getByTestId("benchmark-dot-source");
    expect(codeSource.closest("details")?.open).toBe(false);
    expect(codeSource.textContent).toContain("apps/web/src/");
    expect(screen.getByTestId("benchmark-dot-detail").textContent).toContain("코드에서 확인");

    // 점(도구)을 누르면 근거 주소와 기준일이 열린다.
    // 축은 '비교 축' 단추 하나에서 키보드로도 고른다. 줄마다 단추를 두지 않는다.
    expect(plot.querySelectorAll(".bench-plot__rows button")).toHaveLength(0);
    const contents = plot.querySelector<HTMLButtonElement>(".bench-plot__pick");
    if (!contents) throw new Error("비교 축 단추가 필요합니다.");
    expect(contents.getAttribute("aria-label")).toContain("비교 축");
    fireEvent.keyDown(contents, { key: "Enter" });
    const axisItems = [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')];
    expect(axisItems.map((item) => item.textContent)).toEqual(BENCHMARK_AXES.map((axis) => axis.shortLabel.ko));
    fireEvent.click(axisItems[BENCHMARK_AXES.findIndex((axis) => axis.id === "brush-tactile-perf")]!);
    fireEvent.click(screen.getByTestId("benchmark-dot-tool-procreate"));
    const detail = screen.getByTestId("benchmark-dot-detail");
    const source = within(detail).getByTestId("benchmark-dot-source");
    expect(source.getAttribute("href")).toBe("https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings");
    expect(detail.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-23");
    const brushRow = screen.getByTestId("benchmark-dot-row-brush-tactile-perf");
    expect(brushRow.querySelector('[data-tool="procreate"]')?.getAttribute("class")).toContain("bench-plot__dot--picked");

    const updateBrief = screen.getByTestId("market-update-detail");
    expect(updateBrief.textContent).toContain("5.2.1");
    fireEvent.click(screen.getByTestId("market-update-product-krita"));
    expect(screen.getByTestId("market-update-detail").textContent).toContain("5.3.5");

    for (const api of NEXTGEN_CHROME_API_SPECS) {
      const badge = screen.getByTestId(`benchmark-probe-status-${api.id}`);
      expect(badge.className).toContain("whitespace-nowrap");
    }
    for (const tool of BENCHMARK_TOOLS) {
      expect(screen.getByTestId(`benchmark-tool-cell-${tool.id}`)).toBeTruthy();
    }
    for (const device of BENCHMARK_DEVICE_CARDS) {
      expect(screen.getByTestId(`benchmark-device-card-${device.id}`)).toBeTruthy();
    }

    // 작업 스타일을 고르면 그 스타일의 축만 점 그림에 남는다.
    fireEvent.click(screen.getByTestId("benchmark-persona-tech-director"));
    expect(screen.getByTestId("benchmark-persona-spotlight-tech-director")).toBeTruthy();
    expect(screen.getByTestId("benchmark-axis-panel-scene3d-vrm")).toBeTruthy();
    expect(screen.getByTestId("benchmark-dot-row-scene3d-vrm").getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByTestId("benchmark-persona-all"));
    fireEvent.click(screen.getByTestId("benchmark-axis-tab-rights-delivery"));
    expect(screen.getByTestId("benchmark-axis-panel-rights-delivery")).toBeTruthy();

    fireEvent.click(screen.getByTestId("benchmark-probe-refresh"));
    expect(screen.getByTestId("benchmark-live-probe").textContent).toContain("측정 2회");

    // 고대비는 더보기 안에서 켠다.
    expect(root.getAttribute("data-showcase-high-contrast")).toBe("false");
    fireEvent.keyDown(root.querySelector('button[aria-label="더보기"]') as HTMLElement, { key: "Enter" });
    // 켜짐 상태가 있는 고르기 항목이라 menuitemcheckbox다.
    const contrastItem = [...document.querySelectorAll('[role="menuitemcheckbox"]')].find((item) => item.textContent?.includes("고대비"));
    expect(contrastItem?.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(contrastItem as HTMLElement);
    expect(root.getAttribute("data-showcase-high-contrast")).toBe("true");

    act(() => {
      useI18n.getState().setLang("en");
    });
    expect(root.querySelector("h1")?.textContent).toBe("Compare tools");
    expect(screen.getByTestId("market-update-brief").textContent).toContain("Proposal");
    expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });
});

describe("ToonStudioTechShowcasePage (/tech)", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("switches across all 4 tabs, switches Remotion recipes, runs live Chrome API probe, and toggles high-contrast & en", () => {
    render(
      <MemoryRouter initialEntries={["/tech"]}>
        <ToonStudioTechShowcasePage />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("tech-showcase-page");
    expect(screen.getByTestId("tech-panel-architecture")).toBeTruthy();
    for (const card of TECH_ARCHITECTURE_CARDS) {
      expect(screen.getByTestId(`tech-arch-card-${card.id}`)).toBeTruthy();
    }

    // 탭 2: Remotion 파이프라인 & 레시피 전환
    fireEvent.click(screen.getByTestId("tech-tab-remotion"));
    expect(screen.getByTestId("tech-panel-remotion")).toBeTruthy();
    expect(screen.getByTestId("remotion-recipe-code").textContent).toContain("useCurrentFrame");

    fireEvent.click(screen.getByTestId("remotion-recipe-cli-deterministic-render"));
    expect(screen.getByTestId("remotion-recipe-code").textContent).toContain("tools/media/brand-film");

    // 탭 3: AI 개발 스킬
    fireEvent.click(screen.getByTestId("tech-tab-ai-skills"));
    expect(screen.getByTestId("tech-panel-ai-skills")).toBeTruthy();
    expect(screen.getByTestId("ai-pillar-unconnected-code-gate")).toBeTruthy();

    // 탭 4: 차세대 크롬 API 라이브 프로브
    fireEvent.click(screen.getByTestId("tech-tab-chrome-apis"));
    expect(screen.getByTestId("tech-panel-chrome-apis")).toBeTruthy();
    for (const api of NEXTGEN_CHROME_API_SPECS) {
      expect(screen.getByTestId(`tech-chrome-api-${api.id}`)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("tech-view-transition-demo"));
    expect(screen.getByTestId("tech-probe-runtime-banner").textContent).toContain("#1");

    // 탭 5: 범용 9-LLM · CLI · MCP · API 가이드
    fireEvent.click(screen.getByTestId("tech-tab-llm-mcp-api"));
    expect(screen.getByTestId("tech-panel-llm-mcp-api")).toBeTruthy();
    fireEvent.click(screen.getByTestId("llm-client-claude-code"));
    expect(screen.getByTestId("llm-client-config-json").textContent).toContain("claude-code");
    fireEvent.click(screen.getByTestId("mcp-tool-studio_stroke_endurance_bench"));
    expect(screen.getByTestId("mcp-tool-detail").textContent).toContain("10000");

    // 탭 6: 최신 논문 근거 & 전 페이지 UI/UX 설계
    fireEvent.click(screen.getByTestId("tech-tab-papers-rd"));
    expect(screen.getByTestId("tech-panel-papers-rd")).toBeTruthy();
    expect(screen.getByTestId("research-paper-kubelka-munk-1931")).toBeTruthy();
    expect(screen.getByTestId("sitewide-ux-axis-route-transition-choreography")).toBeTruthy();
    fireEvent.click(screen.getByTestId("paper-filter-crdt"));
    expect(screen.getByTestId("research-paper-yata-yjs-2016")).toBeTruthy();

    // 고대비 토글
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(within(screen.getByRole("menu")).getByText("고대비로 보기"));
    expect(root.getAttribute("data-showcase-high-contrast")).toBe("true");

    // 영문 전환 시 전 탭 한글 잔류 0건
    act(() => {
      useI18n.getState().setLang("en");
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Our technology");
    expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    fireEvent.click(screen.getByTestId("tech-tab-llm-mcp-api"));
    expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("shows the reading guide and the document download section", () => {
    render(
      <MemoryRouter initialEntries={["/tech"]}>
        <ToonStudioTechShowcasePage />
      </MemoryRouter>,
    );
    const guide = screen.getByTestId("tech-reading-guide");
    expect(
      within(guide).getByRole("heading", { name: "이 페이지를 읽는 방법" }),
    ).toBeTruthy();
    expect(guide.querySelectorAll("ol > li")).toHaveLength(
      TECH_SHOWCASE_READING_GUIDE.steps.length,
    );
    expect(guide.textContent).toContain("현재 구현");
    const download = screen.getByTestId("tech-showcase-download");
    expect(
      within(download).getByRole("heading", { name: "기술 쇼케이스를 문서로 내려받기" }),
    ).toBeTruthy();
    expect(within(download).getByRole("button", { name: "PDF로 내려받기" })).toBeTruthy();
    expect(within(download).getByRole("button", { name: "DOCX로 내려받기" })).toBeTruthy();
    expect(within(download).getByRole("button", { name: "Markdown으로 내려받기" })).toBeTruthy();
  });
});

describe("Wave 49C — 9-axis benchmark visual matrix, 1:1 head-to-head & semantic SVG charts", () => {
  afterEach(() => {
    cleanup();
  });

  it("verifies all 9 axes evidencePaths exist on disk and credits native competitor strengths honestly on new axes", () => {
    for (const axis of BENCHMARK_AXES) {
      expect(axis.evidencePaths.length).toBeGreaterThan(0);
      for (const relPath of axis.evidencePaths) {
        expect(existsSync(path.join(REPO_ROOT, relPath)), `${axis.id}: ${relPath}`).toBe(true);
      }
    }

    const tactileAxis = BENCHMARK_AXES.find((axis) => axis.id === "brush-tactile-perf");
    const assistAxis = BENCHMARK_AXES.find((axis) => axis.id === "nondestructive-assist");
    expect(tactileAxis?.order).toBe(8);
    expect(tactileAxis?.cells.rebelle7.status).toBe("native-strength");
    expect(tactileAxis?.cells.procreate.status).toBe("native-strength");
    expect(tactileAxis?.cells.csp.status).toBe("native-strength");
    expect(tactileAxis?.cells.toonstudio.status).toBe("partial");
    expect(assistAxis?.order).toBe(9);
    expect(assistAxis?.cells.toonstudio.status).toBe("current");
    expect(assistAxis?.cells.toonstudio.note.ko).toContain("commitPages");
    expect(tactileAxis?.documentation?.procreate).toBe("https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings");
  });

  it("partitions the 9 axes evenly into 3 domain categories and computes deterministic public-spec coverage scores", () => {
    expect(getBenchmarkAxesByCategory("all")).toHaveLength(9);
    expect(getBenchmarkAxesByCategory("drawing-tactile")).toHaveLength(3);
    expect(getBenchmarkAxesByCategory("scene3d-webtoon")).toHaveLength(3);
    expect(getBenchmarkAxesByCategory("collab-delivery")).toHaveLength(3);

    expect(BENCHMARK_STATUS_COVERAGE_SCORE.current).toBe(100);
    expect(BENCHMARK_STATUS_COVERAGE_SCORE["native-strength"]).toBe(100);
    expect(BENCHMARK_STATUS_COVERAGE_SCORE.none).toBe(0);

    for (const tool of BENCHMARK_TOOLS) {
      const avg = computeToolAverageCoverageIndex(tool.id, BENCHMARK_AXES);
      expect(avg).toBeGreaterThanOrEqual(0);
      expect(avg).toBeLessThanOrEqual(100);
      for (const axis of BENCHMARK_AXES) {
        const score = getToolAxisCoverageScore(axis, tool.id);
        expect(score).toBe(BENCHMARK_STATUS_COVERAGE_SCORE[axis.cells[tool.id].status]);
      }
    }
  });

  it("validates all 6 Head-to-Head competitor profiles expose leads, candid rival strengths, and open round-trip formats", () => {
    expect(COMPETITOR_IDS).toEqual(["csp", "procreate", "photoshop", "rebelle7", "blender", "ibispaint"]);
    for (const compId of COMPETITOR_IDS) {
      const profile = HEAD_TO_HEAD_PROFILES[compId];
      expect(profile.competitorId).toBe(compId);
      expect(profile.toonstudioLeads.length).toBeGreaterThanOrEqual(3);
      expect(profile.competitorStrengths.length).toBeGreaterThanOrEqual(3);
      expect(profile.roundTripFormats.length).toBeGreaterThanOrEqual(2);
      expect(profile.roundTripSteps).toHaveLength(3);
      expect(profile.headline.en).not.toMatch(/[\uAC00-\uD7A3]/u);
      expect(profile.honestVerdict.en).not.toMatch(/[\uAC00-\uD7A3]/u);
    }
  });

  it("validates all 3 workflow toolchain environments compare concrete legacy steps against 3-step ToonStudio browser flow", () => {
    expect(WORKFLOW_ENVIRONMENTS.map((env) => env.id)).toEqual([
      "solo-webtoon",
      "five-person-team",
      "ipad-desktop-hybrid",
    ]);
    for (const env of WORKFLOW_ENVIRONMENTS) {
      expect(env.legacySteps.length).toBeGreaterThan(env.toonstudioSteps.length);
      expect(env.toonstudioSteps).toHaveLength(3);
      expect(env.coexistenceNote.ko.length).toBeGreaterThan(10);
      expect(env.coexistenceNote.en).not.toMatch(/[\uAC00-\uD7A3]/u);
    }
  });

  it("computes finite 9-axis SVG radar polygon geometry and concentric rings", () => {
    const pts = computeRadarGeometry("toonstudio", BENCHMARK_AXES);
    expect(pts).toHaveLength(9);
    for (const pt of pts) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
      expect(Number.isFinite(pt.labelX)).toBe(true);
      expect(Number.isFinite(pt.labelY)).toBe(true);
    }
    const polygon = buildRadarPolygonPoints(pts);
    expect(polygon.split(" ")).toHaveLength(9);
    const ring = computeRadarRingPath(9, 0.5);
    expect(ring.split(" ")).toHaveLength(9);
  });

  it("enforces violet-free OKLCH hues (0% in 270..320 deg) and zero raw hex/rgb/hsl across pigments", () => {
    const colorStrings = [
      ...Object.values(BENCHMARK_SVG_PIGMENTS),
      ...BENCHMARK_HEATMAP_LEGEND.map((item) => item.oklchStroke),
    ];
    expect(BENCHMARK_HEATMAP_LEGEND).toHaveLength(5);

    for (const value of colorStrings) {
      expect(value).not.toMatch(/#[0-9a-fA-F]{3,8}|rgb\(|rgba\(|hsl\(/i);
      const match = value.match(/oklch\(\s*[\d.]+\s+[\d.]+\s+([\d.]+)/);
      expect(match, value).not.toBeNull();
      const hue = Number(match![1]);
      expect(hue < 270 || hue > 320, `${value} hue=${hue}`).toBe(true);
    }
  });

  it("renders the 7x9 visual heatmap (63 cells) and filters rows across all 4 domain category tabs", () => {
    render(<BenchmarkVisualMatrixSection locale="ko" />);

    expect(screen.getByTestId("visual-heatmap-section")).toBeTruthy();
    expect(screen.getByTestId("visual-heatmap-legend").querySelectorAll("li")).toHaveLength(5);
    expect(screen.getByTestId("visual-heatmap-table").querySelectorAll("tbody tr")).toHaveLength(9);

    for (const axis of BENCHMARK_AXES) {
      for (const tool of BENCHMARK_TOOLS) {
        expect(screen.getByTestId(`heatmap-cell-${axis.id}-${tool.id}`)).toBeTruthy();
      }
    }

    fireEvent.click(screen.getByTestId("heatmap-filter-drawing-tactile"));
    expect(screen.getByTestId("visual-heatmap-table").querySelectorAll("tbody tr")).toHaveLength(3);
    expect(screen.getByTestId("heatmap-row-brush-tactile-perf")).toBeTruthy();
    expect(screen.queryByTestId("heatmap-row-nondestructive-assist")).toBeNull();

    fireEvent.click(screen.getByTestId("heatmap-filter-scene3d-webtoon"));
    expect(screen.getByTestId("visual-heatmap-table").querySelectorAll("tbody tr")).toHaveLength(3);
    expect(screen.getByTestId("heatmap-row-nondestructive-assist")).toBeTruthy();

    fireEvent.click(screen.getByTestId("heatmap-filter-collab-delivery"));
    expect(screen.getByTestId("visual-heatmap-table").querySelectorAll("tbody tr")).toHaveLength(3);
    expect(screen.getByTestId("heatmap-row-rights-delivery")).toBeTruthy();

    fireEvent.click(screen.getByTestId("heatmap-filter-all"));
    expect(screen.getByTestId("visual-heatmap-table").querySelectorAll("tbody tr")).toHaveLength(9);
  });

  it("updates inspector bar, syncs 1:1 matchup opponent, and invokes onSelectAxis when clicking heatmap cells", () => {
    const onSelectAxis = vi.fn();
    render(<BenchmarkVisualMatrixSection locale="ko" onSelectAxis={onSelectAxis} />);

    fireEvent.click(screen.getByTestId("heatmap-cell-brush-tactile-perf-rebelle7"));
    expect(onSelectAxis).toHaveBeenCalledWith("brush-tactile-perf");
    expect(screen.getByTestId("heatmap-inspector-bar").textContent).toContain("Rebelle 7");
    expect(screen.getByTestId("h2h-active-panel-rebelle7")).toBeTruthy();
    expect(screen.getByTestId("benchmark-coverage-svg").getAttribute("data-competitor-id")).toBe("rebelle7");
  });

  it("switches all 6 competitors in 1:1 Head-to-Head comparator and displays all 3 structured cards", () => {
    render(<BenchmarkVisualMatrixSection locale="ko" />);

    for (const compId of COMPETITOR_IDS) {
      fireEvent.click(screen.getByTestId(`h2h-competitor-${compId}`));
      expect(screen.getByTestId(`h2h-competitor-${compId}`).getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId(`h2h-active-panel-${compId}`)).toBeTruthy();
      expect(screen.getByTestId("h2h-toonstudio-leads").querySelectorAll("li").length).toBeGreaterThanOrEqual(3);
      expect(screen.getByTestId("h2h-competitor-strengths").querySelectorAll("li").length).toBeGreaterThanOrEqual(3);
      expect(screen.getByTestId("h2h-roundtrip-paths").querySelectorAll("li")).toHaveLength(3);
    }
  });

  it("renders pure semantic SVG coverage chart with mandatory honesty label and toggles radar vs bar mode", () => {
    render(<BenchmarkVisualMatrixSection locale="ko" />);

    const badge = screen.getByTestId("coverage-honesty-badge");
    expect(badge.textContent).toContain("공개 스펙 커버리지 지수 · 실측 성능 아님");

    const radarSvg = screen.getByTestId("benchmark-coverage-svg");
    expect(radarSvg.getAttribute("data-chart-mode")).toBe("radar");
    expect(screen.getByTestId("radar-polygon-toonstudio")).toBeTruthy();
    expect(screen.getByTestId("radar-polygon-competitor")).toBeTruthy();
    expect(radarSvg.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}|rgb\(|rgba\(|hsl\(/i);

    fireEvent.click(screen.getByTestId("coverage-mode-bar"));
    const barSvg = screen.getByTestId("benchmark-coverage-svg");
    expect(barSvg.getAttribute("data-chart-mode")).toBe("bar");
    expect(screen.getByTestId("bar-row-brush-tactile-perf")).toBeTruthy();
    expect(screen.getByTestId("bar-row-nondestructive-assist")).toBeTruthy();
    expect(barSvg.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}|rgb\(|rgba\(|hsl\(/i);
  });

  it("switches across all 3 workflow environments and compares legacy multi-tool vs ToonStudio 3-step flow", () => {
    render(<BenchmarkVisualMatrixSection locale="ko" />);

    expect(screen.getByTestId("workflow-track-legacy").getAttribute("data-step-count")).toBe("5");
    expect(screen.getByTestId("workflow-track-toonstudio").getAttribute("data-step-count")).toBe("3");

    fireEvent.click(screen.getByTestId("workflow-env-five-person-team"));
    expect(screen.getByTestId("workflow-track-legacy").getAttribute("data-step-count")).toBe("6");
    expect(screen.getByTestId("workflow-track-toonstudio").getAttribute("data-step-count")).toBe("3");
    expect(screen.getByTestId("workflow-coexistence-note").textContent).toContain("CMYK");

    fireEvent.click(screen.getByTestId("workflow-env-ipad-desktop-hybrid"));
    expect(screen.getByTestId("workflow-track-legacy").getAttribute("data-step-count")).toBe("5");
    expect(screen.getByTestId("workflow-track-toonstudio").getAttribute("data-step-count")).toBe("3");
    expect(screen.getByTestId("workflow-coexistence-note").textContent).toContain("Procreate");
  });

  it("enforces zero Korean leakage in English mode across all interactive states and min-h-11 on every button", () => {
    render(<BenchmarkVisualMatrixSection locale="en" />);
    const root = screen.getByTestId("benchmark-visual-matrix-hub");

    const buttons = root.querySelectorAll("button");
    expect(buttons.length).toBeGreaterThan(20);
    for (const button of buttons) {
      expect(button.className, button.getAttribute("data-testid") ?? button.textContent ?? "button").toContain("min-h-11");
    }

    expect(screen.getByTestId("coverage-honesty-badge").textContent).toContain(
      "Public-Spec Coverage Index · Not a Performance Benchmark",
    );
    expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    for (const compId of COMPETITOR_IDS) {
      fireEvent.click(screen.getByTestId(`h2h-competitor-${compId}`));
      expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    }

    fireEvent.click(screen.getByTestId("coverage-mode-bar"));
    expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    for (const env of WORKFLOW_ENVIRONMENTS) {
      fireEvent.click(screen.getByTestId(`workflow-env-${env.id}`));
      expect(root.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
    }
  });
});
