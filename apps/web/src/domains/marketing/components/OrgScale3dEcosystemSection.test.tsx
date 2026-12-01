// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CROSS_ENGINE_3D_RECIPES,
  MULTI_TOOL_PIPELINE_STAGES,
  ORG_SCALE_TIERS,
  resolveOrgTierId,
  type OrgTierId,
} from "./org-scale-3d-ecosystem-data";
import { OrgScale3dEcosystemSection } from "./OrgScale3dEcosystemSection";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");
const COMPONENT_DIR = path.join(REPO_ROOT, "apps/web/src/domains/marketing/components");
const HANGUL_RE = /[\uAC00-\uD7A3]/u;

// 금지 경쟁사 상표 및 탈-AI 슬롭 검증 정규식
const FORBIDDEN_COMPETITOR_PATTERN =
  /\b(?:meshy|tripo|sketchup|shapr3d|zbrush|clip\s*studio|photoshop|procreate|midjourney|dall-?e|sora|kling|gather|zep|sowork|notion|figma|canva|acon3d|creco|plotr|tooning|gentoon)\b|nano[-_]?banana|나노\s*바나나|3D\s*셰이퍼/iu; // naming-hygiene-allow-test
const FORBIDDEN_SLOP_PATTERN =
  /\b(?:Lucide|Wand)?Sparkles?(?:Icon)?\b|✨|from-purple|via-indigo|blur-3xl|backdrop-blur|transition-all|motion-reduce:transform-none|운영비\s*0원|극대화|압도적|혁신적|원활한\s+워크플로우|가능하게\s+합니다|경험을\s+제공합니다|차세대|초격차|독보적|패러다임/u;

afterEach(() => {
  cleanup();
});

describe("4단계 조직 규모 3D 생태계 데이터 정합성 · 금지어·슬롭 차단", () => {
  it("4단계 조직·5단계 파이프라인·5대 레시피의 실존 코드 경로와 정직한 Current/Roadmap 분리를 검증한다", () => {
    expect(ORG_SCALE_TIERS.map((tier) => tier.id)).toEqual([
      "solo",
      "duo",
      "small-studio",
      "enterprise-ip",
    ]);
    expect(MULTI_TOOL_PIPELINE_STAGES).toHaveLength(5);
    expect(CROSS_ENGINE_3D_RECIPES).toHaveLength(5);
    expect(resolveOrgTierId("unknown-tier")).toBe("solo");
    expect(resolveOrgTierId("enterprise-ip")).toBe("enterprise-ip");

    for (const tier of ORG_SCALE_TIERS) {
      const hasCurrent = tier.capabilities.some((cap) => cap.maturity === "current");
      const hasRoadmap = tier.capabilities.some((cap) => cap.maturity === "roadmap");
      expect(hasCurrent, `${tier.id} needs current capability`).toBe(true);
      expect(hasRoadmap, `${tier.id} needs honest roadmap separation`).toBe(true);

      for (const cap of tier.capabilities) {
        if (cap.maturity === "current") {
          expect(cap.evidencePath, `${cap.id} must cite repo evidence`).toBeTruthy();
        }
        if (cap.evidencePath) {
          expect(existsSync(path.join(REPO_ROOT, cap.evidencePath)), cap.evidencePath).toBe(true);
        }
        expect(HANGUL_RE.test(cap.title.en), cap.id).toBe(false);
        expect(HANGUL_RE.test(cap.detail.en), cap.id).toBe(false);
        expect(HANGUL_RE.test(cap.honestNote.en), cap.id).toBe(false);
      }
    }

    for (const stage of MULTI_TOOL_PIPELINE_STAGES) {
      expect(existsSync(path.join(REPO_ROOT, stage.evidencePath)), stage.evidencePath).toBe(true);
      expect(HANGUL_RE.test(stage.shortLabel.en), stage.id).toBe(false);
      expect(HANGUL_RE.test(stage.detail.en), stage.id).toBe(false);
    }

    for (const recipe of CROSS_ENGINE_3D_RECIPES) {
      expect(existsSync(path.join(REPO_ROOT, recipe.evidencePath)), recipe.evidencePath).toBe(true);
      expect(HANGUL_RE.test(recipe.title.en), recipe.id).toBe(false);
      expect(HANGUL_RE.test(recipe.summary.en), recipe.id).toBe(false);
      expect(HANGUL_RE.test(recipe.honestScope.en), recipe.id).toBe(false);
    }
  });

  it("프로덕션 소스 파일에 금지 경쟁사 상표·AI 슬롭·any 타입이 0건임을 검증한다", () => {
    const productionFiles = [
      "org-scale-3d-ecosystem-data.ts",
      "OrgScale3dEcosystemSection.tsx",
      "org-scale-3d-ecosystem.css",
    ] as const;

    for (const fileName of productionFiles) {
      const source = readFileSync(path.join(COMPONENT_DIR, fileName), "utf8");
      expect(source, `${fileName} competitor brand check`).not.toMatch(FORBIDDEN_COMPETITOR_PATTERN);
      expect(source, `${fileName} anti-slop check`).not.toMatch(FORBIDDEN_SLOP_PATTERN);
      expect(source, `${fileName} strict type check`).not.toMatch(/:\s*any\b/u);
      expect(source.split("\n").length, `${fileName} size cap`).toBeLessThanOrEqual(650);
    }
  });
});

describe("OrgScale3dEcosystemSection — 4단계 탭 전환 · WAI-ARIA 키보드 · SVG · 5대 레시피", () => {
  it("4개 조직 단계 탭 클릭 전환, aria-selected, Current/Roadmap 배지, 라이브 알림을 검증한다", () => {
    const { container } = render(
      <OrgScale3dEcosystemSection locale="ko" initialTier={"invalid" as OrgTierId} />,
    );

    const tablist = screen.getByRole("tablist", { name: "조직 규모 4단계 선택 탭" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    for (const tab of tabs) {
      expect(tab.className).toContain("min-h-11");
    }

    // 잘못된 initialTier -> solo 안전 폴백
    expect(screen.getByTestId("org-tier-tab-solo").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("org-tier-panel-solo")).toBeTruthy();

    // 4단계 순회 클릭 검증
    const expectations: readonly {
      readonly tierId: OrgTierId;
      readonly expectedKeyword: string;
    }[] = [
      { tierId: "solo", expectedKeyword: "로컬 OPFS SQLite" },
      { tierId: "duo", expectedKeyword: "체크아웃 잠금" },
      { tierId: "small-studio", expectedKeyword: "조직 소유 세계관" },
      { tierId: "enterprise-ip", expectedKeyword: "포렌식 워터마크" },
    ];

    for (const { tierId, expectedKeyword } of expectations) {
      const tab = screen.getByTestId(`org-tier-tab-${tierId}`);
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-selected")).toBe("true");
      expect(tab.getAttribute("tabindex")).toBe("0");

      const panel = screen.getByTestId(`org-tier-panel-${tierId}`);
      expect(panel.getAttribute("role")).toBe("tabpanel");
      expect(panel.textContent).toContain(expectedKeyword);
      expect(panel.textContent).toContain("현재 적용");
      expect(panel.textContent).toContain("단계 확장");
      expect(panel.querySelectorAll('[data-maturity="current"]').length).toBeGreaterThan(0);
      expect(panel.querySelectorAll('[data-maturity="roadmap"]').length).toBeGreaterThan(0);

      for (const dlItem of container.querySelectorAll("dl > div")) {
        expect(dlItem.firstElementChild?.tagName).toBe("DT");
      }
    }

    expect(screen.getByTestId("org-scale-live-status").getAttribute("aria-live")).toBe("polite");
    expect(screen.getByTestId("org-scale-live-status").textContent).toContain("대규모 IP 기업");
  });

  it("WAI-ARIA 키보드 내비게이션(ArrowRight/Left/Up/Down, Home, End)과 수정키 가드를 검증한다", () => {
    render(<OrgScale3dEcosystemSection locale="ko" />);

    const tabSolo = screen.getByTestId("org-tier-tab-solo");
    const tabDuo = screen.getByTestId("org-tier-tab-duo");
    const tabStudio = screen.getByTestId("org-tier-tab-small-studio");
    const tabEnterprise = screen.getByTestId("org-tier-tab-enterprise-ip");

    tabSolo.focus();
    // 수정키 조합(Alt/Ctrl/Meta)은 탭 전환 차단
    fireEvent.keyDown(tabSolo, { key: "ArrowRight", altKey: true });
    expect(tabSolo.getAttribute("aria-selected")).toBe("true");

    // ArrowRight -> duo
    fireEvent.keyDown(tabSolo, { key: "ArrowRight" });
    expect(tabDuo.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabDuo);

    // ArrowDown -> small-studio
    fireEvent.keyDown(tabDuo, { key: "ArrowDown" });
    expect(tabStudio.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabStudio);

    // End -> enterprise-ip
    fireEvent.keyDown(tabStudio, { key: "End" });
    expect(tabEnterprise.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabEnterprise);

    // ArrowRight wraps -> solo
    fireEvent.keyDown(tabEnterprise, { key: "ArrowRight" });
    expect(tabSolo.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabSolo);

    // ArrowLeft wraps -> enterprise-ip
    fireEvent.keyDown(tabSolo, { key: "ArrowLeft" });
    expect(tabEnterprise.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabEnterprise);

    // Home -> solo
    fireEvent.keyDown(tabEnterprise, { key: "Home" });
    expect(tabSolo.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabSolo);
  });

  it("멀티-툴 3D 파이프라인 인라인 SVG, 접근성 설명, 조직별 강조 전환 및 5대 레시피 카드를 검증한다", () => {
    render(<OrgScale3dEcosystemSection locale="ko" />);

    const svg = screen.getByTestId("org-scale-pipeline-svg");
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("viewBox")).toBe("0 0 720 304");
    expect(svg.getAttribute("class")).toContain("w-full");
    expect(svg.querySelector("title")?.textContent).toContain("5단계 멀티-툴 3D 파이프라인");
    expect(svg.querySelector("desc")?.textContent).toContain("Rights BOM");

    const describedById = svg.getAttribute("aria-describedby");
    expect(describedById).toBeTruthy();
    const srItems = document.getElementById(describedById!)?.querySelectorAll("li");
    expect(srItems).toHaveLength(5);

    // 5단계 SVG 노드 존재 및 solo에서는 topology-parts가 보조(false), duo에서는 핵심(true)
    expect(screen.getByTestId("pipeline-stage-node-concept-input")).toBeTruthy();
    expect(screen.getByTestId("pipeline-stage-node-zero-cost-prep")).toBeTruthy();
    expect(screen.getByTestId("pipeline-stage-node-topology-parts").getAttribute("data-stage-highlighted")).toBe("false");
    expect(screen.getByTestId("pipeline-stage-node-blender-vrm")).toBeTruthy();
    expect(screen.getByTestId("pipeline-stage-node-optimize-rights-gate")).toBeTruthy();

    fireEvent.click(screen.getByTestId("org-tier-tab-duo"));
    expect(screen.getByTestId("pipeline-stage-node-topology-parts").getAttribute("data-stage-highlighted")).toBe("true");

    // 5대 크로스-엔진 고품질 3D 레시피 확인
    expect(screen.getByTestId("cross-engine-recipe-one-sheet-to-30cut-vrm").textContent).toContain("1장 → 30컷 VRM 1.0");
    expect(screen.getByTestId("cross-engine-recipe-modular-8node-korean-bg").textContent).toContain("모듈러 8-노드 한국 배경");
    expect(screen.getByTestId("cross-engine-recipe-glb-part-split-5season-skins").textContent).toContain("통짜 GLB 파츠 분리 · 5계절 스킨");
    expect(screen.getByTestId("cross-engine-recipe-uv-non-overlap-white-model").textContent).toContain("360° 비겹침 UV 화이트모델");
    expect(screen.getByTestId("cross-engine-recipe-vrma-motion-and-3mf-usdz-merch").textContent).toContain("풀바디 .vrma 모션 + 3MF/USDZ 실물 굿즈");
  });

  it("영어 로케일에서 전 조직 단계에 한글 누출 0건 및 Current/Roadmap 표시를 검증한다", () => {
    const { container } = render(<OrgScale3dEcosystemSection locale="en" />);

    for (const tier of ORG_SCALE_TIERS) {
      fireEvent.click(screen.getByTestId(`org-tier-tab-${tier.id}`));
      expect(HANGUL_RE.test(container.textContent ?? ""), tier.id).toBe(false);
      expect(container.textContent).toContain("Current");
      expect(container.textContent).toContain("Roadmap");
    }
  });
});
