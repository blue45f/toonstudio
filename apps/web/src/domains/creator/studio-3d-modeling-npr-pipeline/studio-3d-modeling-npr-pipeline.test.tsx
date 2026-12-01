// @vitest-environment jsdom

import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CLEAN_HUMAN_KITBASH_CATALOG,
  DEFAULT_3D_PROVIDER_ADAPTERS,
  GLBFORGE_QUALITY_PROFILES,
  Studio3dModelingNprPanel,
  VIEWPORT_ASPECT_PRESETS,
  WEBTOON_ESSENTIAL_30_POSES,
  WEBTOON_NPR_STYLE_PRESETS,
  buildKitbashRightsBomCertificate,
  buildMultiCutBatchExtractionManifest,
  buildSrgbToonGradientRampBytes,
  computeIsotropicOutlineContract,
  delightRgbAlbedos,
  evaluateGlbForgeBudget,
  evaluateParametricOperationGraph,
  isManifestFreeOfSecrets,
  planAndEvaluate3dAssetPipeline,
  quantizeToneRank,
  unifyVrmMtoonOutlineMaterials,
  validateManifoldMeshTopology,
  type IndexedMesh3d,
  type VrmMtoonLikeMaterial,
  type VrmSceneNodeLike,
} from "./index";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PROD_FILES = readdirSync(MODULE_DIR).filter(
  (name: string) => (name.endsWith(".ts") || name.endsWith(".tsx")) && !name.endsWith(".test.tsx"),
);

afterEach(() => {
  cleanup();
});

describe("A. Three.js 0.184+ 등방 외곽선 1.000× 계약 · WebGPU MToon · De-light", () => {
  it("16:9 · 21:9 · 9:16 · 1:1 전 화면비에서 픽셀 공간 정규화 등방 1.000× 계약과 45° 왜곡 제거를 검증한다", () => {
    const cases = [
      { id: "16:9", w: 1920, h: 1080, ink: 1.62, legacySpread: 1.778, legacyH: 1.62, legacyV: 2.88 },
      { id: "21:9", w: 2560, h: 1080, ink: 1.62, legacySpread: 2.37, legacyH: 1.62, legacyV: 3.84 },
      { id: "9:16", w: 1080, h: 1920, ink: 1.62, legacySpread: 1.778, legacyH: 1.62, legacyV: 0.911 },
      { id: "1:1", w: 1000, h: 1000, ink: 1.5, legacySpread: 1.0, legacyH: 1.5, legacyV: 1.5 },
    ] as const;

    for (const c of cases) {
      const res = computeIsotropicOutlineContract({
        viewportWidth: c.w,
        viewportHeight: c.h,
        targetInkPx: c.ink,
      });
      expect(res.legacySpreadRatio).toBeCloseTo(c.legacySpread, 2);
      expect(res.legacyHorizontalEdgePx).toBeCloseTo(c.legacyH, 2);
      expect(res.legacyVerticalEdgePx).toBeCloseTo(c.legacyV, 2);
      expect(res.isotropicSpreadRatio).toBe(1);
      expect(res.maxTangentialSkewPx).toBeLessThanOrEqual(1e-5);
      expect(res.isIsotropicVerified).toBe(true);
      expect(res.maxDeviationFromTargetPx).toBeLessThanOrEqual(1e-4);
      expect(res.unifiedThicknessFactor).toBeCloseTo((c.ink * 2) / c.h, 6);
      expect(res.vrmcSpecOutlineWidthFactor).toBeCloseTo(c.ink / c.h, 6);
      expect(res.sweep.length).toBe(24);
      expect(res.tslPipelineContract.pipelineClassName).toBe("RenderPipeline");
      expect(res.tslPipelineContract.outlineNodeSignature).toBe("outline(scene, camera, params)");
      expect(res.tslPipelineContract.preservesClipZAndW).toBe(true);
      expect(res.tslPipelineContract.toonNormalSource).toBe("normalView");
    }
    expect(VIEWPORT_ASPECT_PRESETS.length).toBe(4);
  });

  it("WebGL MToonMaterial 및 WebGPU MToonNodeMaterial을 instanceof 없이 플래그로 15건 일괄 통일하고 needsUpdate=true를 강제한다", () => {
    const build15Scene = (kind: "webgl" | "webgpu"): { root: VrmSceneNodeLike; mats: VrmMtoonLikeMaterial[] } => {
      const mats: VrmMtoonLikeMaterial[] = [];
      const children: VrmSceneNodeLike[] = [];
      for (let i = 0; i < 15; i += 1) {
        const outlineMat: VrmMtoonLikeMaterial = {
          name: `part-${i} (Outline)`,
          isMToonMaterial: kind === "webgl",
          isMToonNodeMaterial: kind === "webgpu",
          isOutline: true,
          outlineWidthMode: "worldCoordinates",
          outlineWidthFactor: 0.0005,
          outlineLightingMixFactor: 1,
          needsUpdate: false,
        };
        const surfaceMat: VrmMtoonLikeMaterial = {
          name: `part-${i}`,
          isMToonMaterial: kind === "webgl",
          isMToonNodeMaterial: kind === "webgpu",
          isOutline: false,
          outlineWidthMode: "worldCoordinates",
          outlineWidthFactor: 0.0005,
        };
        mats.push(outlineMat);
        children.push({ name: `mesh-${i}`, material: [surfaceMat, outlineMat] });
      }
      return { root: { name: "vrm-root", children }, mats };
    };

    const webgl = build15Scene("webgl");
    const webglRes = unifyVrmMtoonOutlineMaterials(webgl.root, {
      targetInkPx: 1.6,
      viewportHeight: 1080,
      inkLightingMode: "flat",
    });
    expect(webglRes.verified).toBe(true);
    expect(webglRes.convertedCount).toBe(15);
    expect(webglRes.webglMtoonCount).toBe(15);
    expect(webglRes.needsUpdateAppliedCount).toBe(15);

    const webgpu = build15Scene("webgpu");
    const webgpuRes = unifyVrmMtoonOutlineMaterials(webgpu.root, {
      targetInkPx: 1.6,
      viewportHeight: 1080,
      inkLightingMode: "flat",
    });
    expect(webgpuRes.verified).toBe(true);
    expect(webgpuRes.convertedCount).toBe(15);
    expect(webgpuRes.webgpuMtoonNodeCount).toBe(15);
    for (const mat of webgpu.mats) {
      expect(mat.outlineWidthMode).toBe("screenCoordinates");
      expect(mat.outlineWidthFactor).toBeCloseTo((1.6 * 2) / 1080, 6);
      expect(mat.outlineLightingMixFactor).toBe(0);
      expect(mat.needsUpdate).toBe(true);
    }

    const noneRes = unifyVrmMtoonOutlineMaterials(
      {
        name: "no-outline-vrm",
        material: { isMToonNodeMaterial: true, isOutline: false, outlineWidthMode: "none", outlineWidthFactor: 0 },
      },
      { targetInkPx: 1.6, viewportHeight: 1080 },
    );
    expect(noneRes.verified).toBe(false);
    expect(noneRes.status).toBe("fail-closed-zero-converted");
    expect(noneRes.requiresFallbackHullPass).toBe(true);
  });

  it("웹툰 NPR 5대 프리셋 · sRGB 램프 바이트 인코딩 · posterize 보정 · De-light RGBA 정규화를 검증한다", () => {
    expect(WEBTOON_NPR_STYLE_PRESETS.length).toBe(5);
    const rampBytes = buildSrgbToonGradientRampBytes([0.15, 0.35, 0.6, 1.0]);
    expect(rampBytes.length).toBe(16);
    expect([rampBytes[0], rampBytes[4], rampBytes[8], rampBytes[12]]).toEqual([108, 160, 203, 255]);

    expect(quantizeToneRank(0.99, 4)).toBe(1);
    expect(quantizeToneRank(0, 4)).toBe(0);

    const w = 32;
    const h = 32;
    const baked = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        const shading = 0.2 + (x / (w - 1)) * 0.78;
        baked[idx] = Math.round(230 * shading);
        baked[idx + 1] = Math.round(180 * shading);
        baked[idx + 2] = Math.round(150 * shading);
        baked[idx + 3] = 211;
      }
    }
    const delighted = delightRgbAlbedos(baked, w, h, { strength: 0.9 });
    expect(delighted.neutralizedBakedLighting).toBe(true);
    expect(delighted.luminanceStdAfter).toBeLessThan(delighted.luminanceStdBefore);
    expect(delighted.varianceReductionRatio).toBeGreaterThan(0.35);
    expect(delighted.outputRgba[3]).toBe(211);

    expect(() => delightRgbAlbedos(new Uint8ClampedArray(10), 4, 4)).toThrow(RangeError);
    expect(() =>
      computeIsotropicOutlineContract({ viewportWidth: 0, viewportHeight: 1080, targetInkPx: 1.5 }),
    ).toThrow(RangeError);
  });
});

describe("B. 3D 형태 편집기 연산 그래프 · 다양체 0결함 게이트 · 저작권 클린 BOM", () => {
  it("6대 비파괴 연산과 카탈로그 전 부품(15종)이 다양체 0결함·실측 UV·양의 부피·Z=0 접지를 통과한다", () => {
    const complex = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "아치 벽체", profile: "rect", widthM: 2.6, depthM: 0.4, heightM: 3.2, baseZ: 0.5 },
      { kind: "edge-bevel", labelKo: "2단 베벨", segments: 2, bevelWidthM: 0.04 },
      { kind: "boolean-difference", labelKo: "창문 뚫기", openingWidthM: 1.4, openingHeightM: 1.8, sillHeightM: 0.8 },
      { kind: "linear-array", labelKo: "2열 배열", axis: "x", count: 2, spacingM: 3.2 },
      { kind: "mirror-symmetry", labelKo: "좌우 대칭", axis: "y", offsetM: 2.0 },
      { kind: "floor-ground-z0", labelKo: "바닥 접지", freezeUnitScale: true },
    ]);
    expect(complex.manifold.passed).toBe(true);
    expect(complex.manifold.status).toBe("pass");
    expect(complex.manifold.nonManifoldEdgeCount).toBe(0);
    expect(complex.manifold.bowtieVertexCount).toBe(0);
    expect(complex.manifold.invertedShellCount).toBe(0);
    expect(complex.manifold.shellIntersectionCount).toBe(0);
    expect(complex.manifold.coplanarContactCount).toBe(0);
    expect(complex.manifold.degenerateUvTriangleCount).toBe(0);
    expect(complex.manifold.totalSignedVolumeM3).toBeGreaterThan(0);
    expect(complex.manifold.minZ).toBe(0);

    expect(CLEAN_HUMAN_KITBASH_CATALOG.length).toBe(15);
    for (const part of CLEAN_HUMAN_KITBASH_CATALOG) {
      const res = evaluateParametricOperationGraph(part.defaultOperations);
      expect(res.manifold.passed, `${part.id} 다양체 통과`).toBe(true);
    }
  });

  it("비다양체·느슨한 정점·와이어·영면적·스케일 미적용·Z!=0·UV 누락 결함을 fail-closed로 차단한다", () => {
    const clean = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "기준 박스", profile: "rect", widthM: 1, depthM: 1, heightM: 1 },
      { kind: "edge-bevel", labelKo: "2단 베벨", segments: 2, bevelWidthM: 0.05 },
      { kind: "floor-ground-z0", labelKo: "접지", freezeUnitScale: true },
    ]).mesh;

    const defectCases: readonly { label: string; mesh: IndexedMesh3d }[] = [
      { label: "개방 경계(비다양체)", mesh: { ...clean, triangles: clean.triangles.slice(0, -1) } },
      { label: "느슨한 정점", mesh: { ...clean, vertices: [...clean.vertices, [9, 9, 9]] } },
      { label: "와이어 엣지", mesh: { ...clean, wireEdges: [[0, 1]] } },
      { label: "영면적 삼각형", mesh: { ...clean, triangles: [...clean.triangles, [0, 0, 1]] } },
      { label: "스케일 미적용", mesh: { ...clean, scale: [2, 1, 1] } },
      { label: "바닥 부유(Z!=0)", mesh: { ...clean, vertices: clean.vertices.map(([x, y, z]) => [x, y, z + 0.35]) } },
      { label: "실제 UV 배열 누락", mesh: { ...clean, uvs: undefined, uvTriangles: undefined } },
    ];

    for (const testCase of defectCases) {
      const report = validateManifoldMeshTopology(testCase.mesh);
      expect(report.passed, testCase.label).toBe(false);
      expect(report.status, testCase.label).toBe("fail-closed");
      expect(report.violationsKo.length, testCase.label).toBeGreaterThan(0);
    }
  });

  it("Rights BOM 증명서가 정본 카탈로그 기준으로 클린·검수 필요·미등록 차단을 정확히 판정한다", () => {
    const humanPart = CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.provenance === "human-authored-parametric")!;
    const cc0Part = CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.provenance === "cc0-verified")!;
    const aiPart = CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.provenance === "ai-assisted-remeshed")!;

    const cleanCert = buildKitbashRightsBomCertificate(
      [{ partId: humanPart.id, quantity: 3 }, { partId: cc0Part.id, quantity: 2 }],
      "로판 연회장",
    );
    expect(cleanCert.copyrightRiskLevel).toBe("clean");
    expect(cleanCert.commercialClearance).toBe("cleared");
    expect(cleanCert.digestAlgorithm).toBe("SHA-256");
    expect(cleanCert.integrityDigest.startsWith("sha256:")).toBe(true);

    const reviewCert = buildKitbashRightsBomCertificate(
      [{ partId: aiPart.id, quantity: 1, aiRemeshReviewed: false }],
      "던전 씬",
    );
    expect(reviewCert.copyrightRiskLevel).toBe("review-needed");

    const blockedCert = buildKitbashRightsBomCertificate(
      [{ partId: "unregistered-external-asset", quantity: 1 }],
      "미검증 씬",
    );
    expect(blockedCert.copyrightRiskLevel).toBe("blocked");
    expect(blockedCert.commercialClearance).toBe("blocked");
  });
});

describe("C. 다중 3D 공급자 × GLBForge 4단계 파이프라인 · 30종 포즈 · 멀티컷 추출", () => {
  it("크레딧 부족·자격 미연결 시 fail-closed로 차단하고 중립 공급자 ID를 반환한다", () => {
    const emptyCreditAdapters = DEFAULT_3D_PROVIDER_ADAPTERS.map((a) =>
      a.localZeroCost ? a : { ...a, availableCredits: 5 },
    );

    const failManual = planAndEvaluate3dAssetPipeline({
      sceneId: "scene-01",
      assetKind: "character",
      selectionMode: "cloud-quad-rig",
      maxCreditBudget: 50,
      allowLocalParametricFallback: true,
      requireAutoRig: false,
      requirePartSegmentation: false,
      targetQuadCount: 12000,
      glbForgeProfileId: "mobile-hero",
      assetMetrics: { triangleCount: 80000, drawCalls: 3, fileSizeMb: 4.5, maxTextureResPx: 1024, materialSlots: 3, nonManifoldEdges: 0 },
      cutCount: 10,
      aspectPresetId: "9:16",
      targetInkPx: 1.6,
      adapters: emptyCreditAdapters,
    });
    expect(failManual.overallStatus).toBe("fail-closed");
    expect(failManual.stage1.status).toBe("fail-closed");
    expect(failManual.stage1.fallbackRecommendationId).toBe("local-parametric");
    expect(isManifestFreeOfSecrets(failManual)).toBe(true);

    const autoFallback = planAndEvaluate3dAssetPipeline({
      sceneId: "scene-02",
      assetKind: "background-prop",
      selectionMode: "auto",
      maxCreditBudget: 30,
      allowLocalParametricFallback: true,
      requireAutoRig: false,
      requirePartSegmentation: true,
      targetQuadCount: 6000,
      glbForgeProfileId: "desktop-hero",
      assetMetrics: { triangleCount: 95000, drawCalls: 5, fileSizeMb: 8.2, maxTextureResPx: 2048, materialSlots: 5, nonManifoldEdges: 0 },
      cutCount: 24,
      aspectPresetId: "16:9",
      targetInkPx: 1.5,
      adapters: emptyCreditAdapters,
    });
    expect(autoFallback.stage1.selectedProviderId).toBe("local-parametric");
    expect(autoFallback.stage1.estimatedCostCredits).toBe(0);
    expect(autoFallback.overallStatus).toBe("ready");
    expect(isManifestFreeOfSecrets({ badLeak: "sk-live-secret123456789" })).toBe(false);

    // 경량 파츠 분할형(cloud-lowpoly-parts) 어댑터도 자동 리깅을 지원해 캐릭터 30종 포즈를 활성화한다
    const lowpolyPartsAdapter = DEFAULT_3D_PROVIDER_ADAPTERS.find(
      (a) => a.providerId === "cloud-lowpoly-parts",
    );
    expect(lowpolyPartsAdapter?.supportsAutoRig).toBe(true);
    const lowpolyRigPlan = planAndEvaluate3dAssetPipeline({
      sceneId: "scene-char-rig",
      assetKind: "character",
      selectionMode: "cloud-lowpoly-parts",
      maxCreditBudget: 50,
      allowLocalParametricFallback: true,
      requireAutoRig: true,
      requirePartSegmentation: true,
      targetQuadCount: 12000,
      glbForgeProfileId: "mobile-hero",
      assetMetrics: { triangleCount: 80000, drawCalls: 3, fileSizeMb: 4.5, maxTextureResPx: 1024, materialSlots: 3, nonManifoldEdges: 0 },
      cutCount: 6,
      aspectPresetId: "9:16",
      targetInkPx: 1.6,
    });
    expect(lowpolyRigPlan.stage1.status).toBe("selected");
    expect(lowpolyRigPlan.stage1.selectedProviderId).toBe("cloud-lowpoly-parts");
    expect(lowpolyRigPlan.stage2.autoRigEnabled).toBe(true);
    expect(lowpolyRigPlan.stage2.compatiblePoseCount).toBe(30);
  });

  it("GLBForge 3종 예산 게이트 · 웹툰 30종 포즈 · 60컷 일괄 추출(EXR/PNG + 카메라 내참수)을 검증한다", () => {
    expect(Object.keys(GLBFORGE_QUALITY_PROFILES)).toEqual([
      "mobile-hero",
      "desktop-hero",
      "product-configurator",
    ]);

    const mobilePass = evaluateGlbForgeBudget("mobile-hero", {
      triangleCount: 120_000,
      drawCalls: 4,
      fileSizeMb: 5.5,
      maxTextureResPx: 1024,
      materialSlots: 4,
      nonManifoldEdges: 0,
    });
    expect(mobilePass.passed).toBe(true);

    const mobileFail = evaluateGlbForgeBudget("mobile-hero", {
      triangleCount: 300_000,
      drawCalls: 9,
      fileSizeMb: 11.2,
      maxTextureResPx: 4096,
      materialSlots: 7,
      nonManifoldEdges: 4,
    });
    expect(mobileFail.passed).toBe(false);
    expect(mobileFail.prescriptions.map((p) => p.kind)).toEqual([
      "decimate",
      "batch-materials",
      "downscale-texture",
      "compress-glb",
      "repair-manifold",
    ]);

    expect(WEBTOON_ESSENTIAL_30_POSES.length).toBe(30);
    expect(new Set(WEBTOON_ESSENTIAL_30_POSES.map((p) => p.id)).size).toBe(30);

    const batch = buildMultiCutBatchExtractionManifest({
      sceneId: "ep12-street",
      cutCount: 60,
      aspectPresetId: "9:16",
      targetInkPx: 1.6,
      enabledPasses: ["line-art", "cel-tone", "depth-linear", "normal-view", "object-id-mask"],
    });
    expect(batch.cutCount).toBe(60);
    expect(batch.totalOutputFiles).toBe(300);
    expect(batch.isotropicSpreadRatio).toBe(1);
    expect(batch.cuts[0]?.outputFiles).toContain("ep12-street_cut01_depth-linear.exr");
    expect(batch.cuts[0]?.outputFiles).toContain("ep12-street_cut01_normal-view.exr");
    expect(batch.cuts[0]?.verticalFovDeg).toBeGreaterThan(10);
  });
});

describe("D. Calm Atelier 통합 UI · WAI-ARIA 로빙 tabIndex · reduced-motion · 정적 위생", () => {
  it("화면비 스위처(16:9→21:9→9:16), 4탭 키보드 로빙 포커스, hidden 마운트 패널, 실시간 reduced-motion을 검증한다", () => {
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;
    let currentMatches = false;

    window.matchMedia = ((query: string): MediaQueryList =>
      ({
        matches: query.includes("prefers-reduced-motion") ? currentMatches : false,
        media: query,
        onchange: null,
        addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
          if (typeof cb === "function") listeners.add(cb as (e: MediaQueryListEvent) => void);
        },
        removeEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
          if (typeof cb === "function") listeners.delete(cb as (e: MediaQueryListEvent) => void);
        },
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => true,
      }) as MediaQueryList);

    try {
      render(<Studio3dModelingNprPanel />);

      expect(screen.getByTestId("outline-spread-readout").textContent).toContain("1.778×");
      fireEvent.click(screen.getByRole("button", { name: /21:9/ }));
      expect(screen.getByTestId("outline-spread-readout").textContent).toContain("2.370×");
      expect(screen.getByTestId("outline-spread-readout").textContent).toContain("1.000×");
      fireEvent.click(screen.getByRole("button", { name: /9:16/ }));
      expect(screen.getByTestId("isotropic-outline-comparison-svg").getAttribute("aria-label")).toContain("1.000배");

      const tabs = screen.getAllByRole("tab");
      expect(tabs.length).toBe(4);
      expect(tabs[0]?.getAttribute("tabindex")).toBe("0");
      expect(tabs[1]?.getAttribute("tabindex")).toBe("-1");

      tabs[0]?.focus();
      fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
      expect(document.activeElement).toBe(tabs[1]);
      expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

      const allPanels = screen.getAllByRole("tabpanel", { hidden: true });
      expect(allPanels.length).toBe(4);
      expect(allPanels[0]?.hasAttribute("hidden")).toBe(true);
      expect(allPanels[1]?.hasAttribute("hidden")).toBe(false);

      fireEvent.keyDown(tabs[1]!, { key: "End" });
      expect(document.activeElement).toBe(tabs[3]);
      fireEvent.keyDown(tabs[3]!, { key: "Home" });
      expect(document.activeElement).toBe(tabs[0]);

      fireEvent.click(tabs[1]!);
      expect(screen.getByTestId("manifold-gate-badge").textContent).toContain("0결함");
      fireEvent.click(screen.getByRole("button", { name: /결함 차단 점검/ }));
      expect(screen.getByTestId("manifold-gate-badge").textContent).toContain("Fail-Closed");

      expect(screen.getByTestId("studio-3d-modeling-npr-panel").getAttribute("data-reduced-motion")).toBe("no-preference");
      act(() => {
        currentMatches = true;
        for (const fn of listeners) {
          fn({ matches: true, media: "(prefers-reduced-motion: reduce)" } as MediaQueryListEvent);
        }
      });
      expect(screen.getByTestId("studio-3d-modeling-npr-panel").getAttribute("data-reduced-motion")).toBe("reduce");
      expect(screen.getByTestId("reduced-motion-indicator").textContent).toContain("동작 줄이기");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("정적 위생 감사: 프로덕션 <=680줄 · 테스트 <=650줄 · 원시 색상/슬롭/웹스토리지/경쟁사명 0건 · 강제색상 포커스", () => {
    const bannedBrandUi = [
      ["3D", " 셰이퍼"].join(""),
      ["Shapr", "3D"].join(""),
      ["Tri", "po"].join(""),
    ];
    const sparkleEmoji = String.fromCodePoint(0x2728);
    const rawHexRegex = /#[0-9a-fA-F]{3,8}\b/u;
    const rawFnColorRegex = /\b(?:rgba?|hsla?)\(/u;
    const storageRegex = /\b(?:localStorage|sessionStorage)\b/u;

    for (const fileName of PROD_FILES) {
      const src = readFileSync(resolve(MODULE_DIR, fileName), "utf8");
      const lineCount = src.split("\n").length;
      expect(lineCount, `${fileName} <= 680줄`).toBeLessThanOrEqual(680);

      expect(src.includes("Sparkles"), `${fileName} Sparkles 0건`).toBe(false);
      expect(src.includes(sparkleEmoji), `${fileName} 이모지 0건`).toBe(false);
      expect(src.includes("transition-all"), `${fileName} transition-all 0건`).toBe(false);
      expect(src.includes("bg-clip-text"), `${fileName} bg-clip-text 0건`).toBe(false);
      expect(rawHexRegex.test(src), `${fileName} raw hex 0건`).toBe(false);
      expect(rawFnColorRegex.test(src), `${fileName} raw rgb/hsl 0건`).toBe(false);
      expect(storageRegex.test(src), `${fileName} Web Storage 0건`).toBe(false);

      for (const brand of bannedBrandUi) {
        expect(src.includes(brand), `${fileName} 경쟁사명 '${brand}' 미노출`).toBe(false);
      }

      if (fileName.endsWith(".tsx")) {
        expect(src.toLowerCase().includes(["tri", "po"].join("")), `${fileName} UI 브랜드 미노출`).toBe(false);
        expect(src.toLowerCase().includes(["shapr", "3d"].join("")), `${fileName} UI 브랜드 미노출`).toBe(false);
        expect(
          src.includes("focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent"),
          `${fileName} 강제 색상 모드 포커스`,
        ).toBe(true);
      }
    }

    for (const testName of readdirSync(MODULE_DIR).filter((n: string) => n.endsWith(".test.tsx"))) {
      const tSrc = readFileSync(resolve(MODULE_DIR, testName), "utf8");
      expect(tSrc.split("\n").length, `${testName} <= 650줄`).toBeLessThanOrEqual(650);
    }
  });
});
