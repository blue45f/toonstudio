// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { computeDomainAxisLeaders, toggleDomainSelection } from "./domain-peer-benchmark-types";
import { THREE_D_BENCHMARK_DATASET } from "./three-d-benchmark-dataset";
import {
  THREE_D_BENCHMARK_AXES,
  THREE_D_BENCHMARK_SNAPSHOT_DATE,
  THREE_D_COMPARE_PRESETS,
  THREE_D_INTERNALIZATION_TAKEAWAYS,
  THREE_D_SERVICE_CATEGORIES,
  deriveOfficialHostname,
} from "./three-d-competitor-benchmark-data";
import {
  THREE_D_BENCHMARK_SERVICES,
  THREE_D_VALID_SERVICE_IDS,
  getThreeDServiceById,
} from "./three-d-competitor-profiles-data";

import { ThreeDToolsBenchmarkPage } from "@/domains/showcase/public/three-d-tools-benchmark";
import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { resolveSeoRoutePolicy } from "@/shared/lib/seo-route-policy";
import { openPageExtras } from "@/shared/components/scene/page-extras.test-support";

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
      "apps/web/src/domains/marketing/components/three-d-competitor-benchmark-data.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-core.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-extended.ts",
      "apps/web/src/domains/marketing/components/three-d-competitor-profiles-data.ts",
      "apps/web/src/domains/marketing/components/three-d-benchmark-dataset.ts",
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
    const minGuard = toggleDomainSelection(["tooning-plus", "csp-3d"], "csp-3d");
    expect(minGuard.event).toBe("min-locked");
    expect(minGuard.nextIds).toEqual(["tooning-plus", "csp-3d"]);

    const added = toggleDomainSelection(["tooning-plus", "csp-3d"], "abler");
    expect(added.event).toBe("added");
    expect(added.nextIds).toEqual(["tooning-plus", "csp-3d", "abler"]);

    const replaced = toggleDomainSelection(
      ["tooning-plus", "csp-3d", "character-sculpt-app", "vroid-studio"],
      "snaptoon",
    );
    expect(replaced.event).toBe("added");
    expect(replaced.replacedId).toBe("tooning-plus");
    expect(replaced.nextIds).toEqual(["csp-3d", "character-sculpt-app", "vroid-studio", "snaptoon"]);

    const pair = THREE_D_BENCHMARK_DATASET.services.filter((service) => ["abler", "vroid-studio"].includes(service.id));
    expect([...computeDomainAxisLeaders(pair, "bgSkp")]).toEqual(["abler"]);
    expect([...computeDomainAxisLeaders(pair, "characterVrm")]).toEqual(["vroid-studio"]);
  });

  it("공용 비교 화면으로 옮긴 자료가 원본 점수·근거·현재와 목표를 하나도 빠뜨리지 않는다", () => {
    expect(THREE_D_BENCHMARK_DATASET.services).toHaveLength(THREE_D_BENCHMARK_SERVICES.length);
    for (const source of THREE_D_BENCHMARK_SERVICES) {
      const copied = THREE_D_BENCHMARK_DATASET.services.find((service) => service.id === source.id);
      expect(copied?.roleBadge.ko.length, source.id).toBeGreaterThan(0);
      expect(copied?.roleBadge.en.length, source.id).toBeGreaterThan(0);
      for (const axis of THREE_D_BENCHMARK_AXES) {
        expect(copied?.scores[axis.id], `${source.id}:${axis.id}`).toBe(source.axes[axis.id].score);
        expect(copied?.scoreNotes?.[axis.id], `${source.id}:${axis.id}`).toBe(source.axes[axis.id].note);
      }
    }
    const position = getThreeDServiceById("toonstudio")?.currentVsTarget;
    expect(THREE_D_BENCHMARK_DATASET.selfPositionPoints.map((point) => point.title)).toEqual([...(position?.current ?? []), ...(position?.target ?? [])]);
    expect(THREE_D_BENCHMARK_DATASET.positionNote?.evidencePaths).toBe(position?.evidencePaths);
  });
});

describe("ThreeDToolsBenchmarkPage — 상호 비교 인터랙션·접근성·로케일", () => {
  it("추천 비교를 바꾸고 서비스를 넣고 빼며, 찾기 조건을 지우면 검색칸으로 돌아온다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/3d-benchmarks"]}>
        <ThreeDToolsBenchmarkPage />
      </MemoryRouter>,
    );
    const slots = () => [...screen.getByTestId("three-d-peer-selected-slots").children].map((slot) => slot.getAttribute("data-testid")?.replace("three-d-peer-slot-", ""));
    const remove = (id: string) => {
      fireEvent.click(within(screen.getByTestId(`three-d-peer-slot-${id}`)).getAllByRole("button")[0]!);
      fireEvent.click(screen.getByTestId(`three-d-peer-remove-${id}`));
    };

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("3D");
    expect(slots()).toEqual(["tooning-plus", "csp-3d", "character-sculpt-app", "vroid-studio"]);

    const svg = screen.getByTestId("three-d-peer-peer-radar-svg");
    expect(svg.getAttribute("role")).toBe("img");
    const describedBy = svg.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.querySelectorAll("li")).toHaveLength(10);

    const preset = THREE_D_COMPARE_PRESETS.find((item) => item.id === "bg-render-lt-four");
    fireEvent.keyDown(screen.getByRole("button", { name: "비교 도구" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: preset?.label.ko }));
    expect(slots()).toEqual(["abler", "snaptoon", "toonit", "csp-3d"]);

    // 두 개가 남으면 더 빼지 않고 이유를 알린다
    remove("toonit");
    remove("csp-3d");
    remove("abler");
    expect(slots()).toEqual(["abler", "snaptoon"]);
    expect(screen.getByTestId("three-d-peer-live").textContent).toContain("2개는 있어야");

    fireEvent.click(screen.getByTestId("three-d-peer-toggle-compare-designdoll"));
    expect(slots()).toEqual(["abler", "snaptoon", "designdoll"]);
    expect(screen.getByTestId("three-d-peer-live").textContent).toContain("DesignDoll");

    const category = THREE_D_SERVICE_CATEGORIES.find((item) => item.id === "ai-3d-factory");
    fireEvent.keyDown(screen.getByRole("button", { name: "모든 분류" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: category?.label.ko }));
    expect(screen.getByTestId("three-d-peer-catalog-status").textContent).toBe("19개 중 3개");

    const search = screen.getByTestId("three-d-peer-search-input");
    fireEvent.change(search, { target: { value: "없는서비스키워드xyz" } });
    expect(screen.getByTestId("three-d-peer-empty-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("three-d-peer-reset-filters"));
    expect(document.activeElement).toBe(search);
    expect(screen.getByTestId("three-d-peer-catalog-status").textContent).toBe("19개");

    for (const dlItem of container.querySelectorAll("dl > div")) {
      expect(dlItem.firstElementChild?.tagName).toBe("DT");
    }

    const official = screen.getByTestId("three-d-peer-official-link-tooning-plus");
    expect(official.getAttribute("rel")).toBe("noopener noreferrer");
    expect(official.getAttribute("target")).toBe("_blank");
    expect(official.textContent).toContain("새 탭에서 열림");

    await openPageExtras();
    expect(screen.getByTestId("three-d-peer-honesty-banner").textContent).toContain("오프라인 배치");
    expect(screen.getByTestId("three-d-peer-self-position-section")).toBeTruthy();
    expect(screen.getByTestId("three-d-peer-position-note").textContent).toContain("0원");
    expect(within(screen.getByTestId("three-d-peer-internalization-insights")).getAllByRole("article")).toHaveLength(6);

    // 더보기에서 이웃 화면으로 간다
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const hrefs = screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")).filter(Boolean);
    expect(hrefs).toEqual([
      "/studio/bg3d",
      "/studio/poser",
      "/about/technology/benchmarks/3d-studio",
      "/about/technology/exclusive-capabilities",
      "/about/technology/drawing-compare",
    ]);
  });

  it("ThreeDToolsBenchmarkPage 영어 로케일에서 한글 누출 0건과 공개·SEO 계약을 검증한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/technology/3d-benchmarks"]}>
        <ThreeDToolsBenchmarkPage localeOverride="en" />
      </MemoryRouter>,
    );

    const root = screen.getByTestId("three-d-tools-benchmark-page");
    expect(root.getAttribute("lang")).toBe("en");
    // 상표·비제휴 고지는 전용 덱을 공용 비교 화면으로 합친 뒤에도 그대로 있어야 한다.
    expect(screen.getByTestId("competitor-trademark-disclaimer").textContent).toContain(THREE_D_BENCHMARK_SNAPSHOT_DATE);
    expect(HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    expect(isPublicCreativeRoute("/about/technology/3d-benchmarks")).toBe(true);
    expect(resolveSeoRoutePolicy("/about/technology/3d-benchmarks").indexable).toBe(true);
  });
});
