// @vitest-environment jsdom

import { createHash } from "node:crypto";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  CLEAN_HUMAN_KITBASH_CATALOG,
  DEFAULT_3D_PROVIDER_ADAPTERS,
  MAX_DELIGHT_PIXEL_COUNT,
  Studio3dModelingNprPanel,
  assertManifestFreeOfSecrets,
  buildKitbashRightsBomCertificate,
  buildMultiCutBatchExtractionManifest,
  computeIsotropicOutlineContract,
  computeMtoonOutlineWidthFactor,
  createViewportOutlineSyncController,
  delightRgbAlbedos,
  evaluateGlbForgeBudget,
  evaluateParametricOperationGraph,
  planAndEvaluate3dAssetPipeline,
  sha256Hex,
  unifyVrmMtoonOutlineMaterials,
  validateManifoldMeshTopology,
  type IndexedMesh3d,
  type VrmMtoonLikeMaterial,
  type VrmSceneNodeLike,
} from "./index";

afterEach(() => {
  cleanup();
});

describe("Track-26 적대적 감사 P1(15건) · P2(18건) 하드닝 회귀 검증", () => {
  it("[P1-1, P1-2, P2-5~8] MToon 양쪽 런타임 정합, 45° 0.93× 왜곡 실측 vs 1.000× 복원, 부분 통일·재컴파일·DPR 리사이즈", () => {
    // P1-1: pinned three-vrm-3.5 (2*px/H) vs VRMC 1.0 spec (px/H) 명시 구분
    expect(computeMtoonOutlineWidthFactor(1.6, 1080, "three-vrm-3.5")).toBeCloseTo(3.2 / 1080, 8);
    expect(computeMtoonOutlineWidthFactor(1.6, 1080, "vrmc-spec-1.0")).toBeCloseTo(1.6 / 1080, 8);

    const specContract = computeIsotropicOutlineContract({
      viewportWidth: 2560,
      viewportHeight: 1080,
      targetInkPx: 1.62,
      mtoonRuntime: "vrmc-spec-1.0",
    });
    expect(specContract.mtoonOutlineWidthFactor).toBeCloseTo(1.62 / 1080, 6);
    expect(specContract.unifiedThicknessFactor).toBeCloseTo((1.62 * 2) / 1080, 6);
    // P1-2: 기존 단순 clipNorm.x/aspect는 21:9 45°에서 ~0.926× 수축하지만, 픽셀 공간 복원은 1.000×·접선편향 0
    expect(specContract.naive45DegMinRatio).toBeLessThan(0.95);
    expect(specContract.isotropicSpreadRatio).toBe(1);
    expect(specContract.maxTangentialSkewPx).toBe(0);
    expect(specContract.tslPipelineContract.preservesClipZAndW).toBe(true);

    // P2-5: sweepStepDeg 극단값 [1, 45] 클램프(무한 루프 및 180° 단일 방향 왜곡 차단)
    const tinyStep = computeIsotropicOutlineContract({
      viewportWidth: 1920, viewportHeight: 1080, targetInkPx: 1.5, sweepStepDeg: 1e-7,
    });
    expect(tinyStep.appliedSweepStepDeg).toBe(1);
    expect(tinyStep.sweep.length).toBe(360);
    const hugeStep = computeIsotropicOutlineContract({
      viewportWidth: 1920, viewportHeight: 1080, targetInkPx: 1.5, sweepStepDeg: 200,
    });
    expect(hugeStep.appliedSweepStepDeg).toBe(45);
    expect(hugeStep.legacySpreadRatio).toBeGreaterThan(1.7);

    // P2-6: mode='none' 표면이 혼재하면 partial-fallback-required & verified=false
    const partialScene: VrmSceneNodeLike = {
      children: [
        { material: { isMToonNodeMaterial: true, isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.001, needsUpdate: false } },
        { material: { isMToonNodeMaterial: true, isOutline: false, outlineWidthMode: "none", outlineWidthFactor: 0 } },
      ],
    };
    const partialRes = unifyVrmMtoonOutlineMaterials(partialScene, { targetInkPx: 1.6, viewportHeight: 1080 });
    expect(partialRes.verified).toBe(false);
    expect(partialRes.status).toBe("partial-fallback-required");

    // P2-7, P2-8: 첫 전환 시에만 needsUpdate=true, 이후 슬라이더/리사이즈/DPR 갱신에서는 재컴파일 0건
    const outlineMat: VrmMtoonLikeMaterial = {
      isMToonNodeMaterial: true, isOutline: true, outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0005, needsUpdate: false,
    };
    const ctrl = createViewportOutlineSyncController(
      { material: outlineMat },
      { targetInkPx: 1.6, viewportHeight: 1080, devicePixelRatio: 1 },
    );
    expect(ctrl.getLatestResult().needsUpdateAppliedCount).toBe(1);
    outlineMat.needsUpdate = false;
    const resized = ctrl.updateViewport(1920, 1080, 2, 2.0);
    expect(resized.needsUpdateAppliedCount).toBe(0);
    expect(outlineMat.needsUpdate).toBe(false);
    expect(outlineMat.outlineWidthFactor).toBeCloseTo((2.0 * 2) / 2160, 6);
    ctrl.dispose();
  });

  it("[P1-3~6, P2-2~3] 보우타이·반전 셸·중복면·미용접 심·CSG 겹침·실측 UV 면적·반전 개구부·파괴 연산 순서 검증", () => {
    const unitBox = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "박스", profile: "rect", widthM: 1, depthM: 1, heightM: 1 },
      { kind: "floor-ground-z0", labelKo: "접지", freezeUnitScale: true },
    ]).mesh;

    // P1-3a: 반전 셸(모든 삼각형 와인딩 반전 → signed volume < 0) 차단
    const inverted: IndexedMesh3d = {
      ...unitBox,
      triangles: unitBox.triangles.map(([a, b, c]) => [a, c, b]),
    };
    const invRep = validateManifoldMeshTopology(inverted);
    expect(invRep.passed).toBe(false);
    expect(invRep.invertedShellCount).toBe(1);
    expect(invRep.totalSignedVolumeM3).toBeLessThan(0);

    // P1-3b: 이중면([a,b,c] + [a,c,b]) 차단
    const doubleFace: IndexedMesh3d = {
      vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]],
      triangles: [[0, 1, 2], [0, 2, 1]],
      uvs: [[0, 0], [1, 0], [0, 1]],
      scale: [1, 1, 1],
      materialSlots: ["m"],
    };
    expect(validateManifoldMeshTopology(doubleFace).duplicateFaceCount).toBe(1);

    // P1-3c: 보우타이 정점(두 피라미드/정사면체가 꼭짓점 (0,0,1) 하나를 공유) 차단
    const bowtieMesh: IndexedMesh3d = {
      vertices: [
        [0, 0, 1], [1, 0, 0], [0, 1, 0], [-1, -1, 0],
        [1, 0, 2], [0, 1, 2], [-1, -1, 2],
      ],
      triangles: [
        [0, 2, 1], [0, 3, 2], [0, 1, 3], [1, 2, 3],
        [0, 4, 5], [0, 5, 6], [0, 6, 4], [4, 6, 5],
      ],
      uvs: [
        [0.5, 0.5], [1, 0], [0, 1], [0, 0],
        [1, 0.2], [0.2, 1], [0.1, 0.1],
      ],
      scale: [1, 1, 1],
      materialSlots: ["m"],
    };
    const bowtieRep = validateManifoldMeshTopology(bowtieMesh);
    expect(bowtieRep.passed).toBe(false);
    expect(bowtieRep.bowtieVertexCount).toBeGreaterThan(0);

    // P1-4: 미용접 분할 정점(UV 심·하드 노멀처럼 삼각형마다 정점 복제)이 오탐 없이 통과
    const splitVerts: (readonly [number, number, number])[] = [];
    const splitTris: (readonly [number, number, number])[] = [];
    const splitUvs: (readonly [number, number])[] = [];
    unitBox.triangles.forEach(([a, b, c], ti) => {
      const base = splitVerts.length;
      splitVerts.push(unitBox.vertices[a]!, unitBox.vertices[b]!, unitBox.vertices[c]!);
      splitTris.push([base, base + 1, base + 2]);
      const uvT = unitBox.uvTriangles![ti]!;
      splitUvs.push(unitBox.uvs![uvT[0]]!, unitBox.uvs![uvT[1]]!, unitBox.uvs![uvT[2]]!);
    });
    const splitRep = validateManifoldMeshTopology({
      vertices: splitVerts,
      triangles: splitTris,
      uvs: splitUvs,
      scale: [1, 1, 1],
      materialSlots: ["m"],
    });
    expect(splitRep.passed).toBe(true);
    expect(splitRep.unweldedSeamVertexCount).toBeGreaterThan(0);

    // P1-5: 겹치는 배열 / 동일 평면 접촉 다중 셸은 fail-closed 차단, 단일 셸 계단 union은 1컴포넌트 통과
    const overlappingArray = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "박스", profile: "rect", widthM: 2, depthM: 1, heightM: 1 },
      { kind: "linear-array", labelKo: "겹친 배열", axis: "x", count: 2, spacingM: 1.0 },
      { kind: "floor-ground-z0", labelKo: "접지", freezeUnitScale: true },
    ]);
    expect(overlappingArray.manifold.passed).toBe(false);
    expect(overlappingArray.manifold.shellIntersectionCount).toBeGreaterThan(0);

    const coplanarOffset = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "박스", profile: "rect", widthM: 1, depthM: 1, heightM: 1 },
      { kind: "boolean-union", labelKo: "동일 평면 접촉", addWidthM: 1, addDepthM: 0.6, addHeightM: 0.8, offsetM: [1.0, 0.1, 0] },
      { kind: "floor-ground-z0", labelKo: "접지", freezeUnitScale: true },
    ]);
    expect(coplanarOffset.manifold.passed).toBe(false);
    expect(coplanarOffset.manifold.coplanarContactCount).toBeGreaterThan(0);

    const desk = evaluateParametricOperationGraph(
      CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.id === "office-dual-monitor-desk")!.defaultOperations,
    );
    expect(desk.manifold.passed).toBe(true);
    expect(desk.manifold.componentCount).toBe(1);

    // P1-6: 0면적 UV(모든 UV를 (0,0)으로 붕괴) 차단 + freezeUnitScale:false 시 스케일 보존
    const flatUvRep = validateManifoldMeshTopology({
      ...unitBox,
      uvs: unitBox.uvs!.map(() => [0, 0] as const),
    });
    expect(flatUvRep.passed).toBe(false);
    expect(flatUvRep.degenerateUvTriangleCount).toBe(unitBox.triangles.length);

    const unfrozenScale = evaluateParametricOperationGraph([
      { kind: "sketch-extrude", labelKo: "스케일 박스", profile: "rect", widthM: 1, depthM: 1, heightM: 1, initialScale: [2, 1, 1] },
      { kind: "floor-ground-z0", labelKo: "스케일 미고정", freezeUnitScale: false },
    ]);
    expect(unfrozenScale.manifold.passed).toBe(false);
    expect(unfrozenScale.manifold.scaleApplied).toBe(false);

    // P2-2: 얇은 높이(0.24m)에서 반전 개구부 링 차단
    expect(() =>
      evaluateParametricOperationGraph([
        { kind: "sketch-extrude", labelKo: "낮은 벽", profile: "rect", widthM: 2, depthM: 0.3, heightM: 0.24 },
        { kind: "boolean-difference", labelKo: "반전 창문", openingWidthM: 1.0, openingHeightM: 0.5, sillHeightM: 0.1 },
      ]),
    ).toThrow(RangeError);

    // P2-3: 배열 이후 기초 솔리드 재생성 연산은 조용히 버리지 않고 오류 발생
    expect(() =>
      evaluateParametricOperationGraph([
        { kind: "sketch-extrude", labelKo: "벽", profile: "rect", widthM: 2, depthM: 0.3, heightM: 2.5 },
        { kind: "linear-array", labelKo: "배열", axis: "x", count: 2, spacingM: 3 },
        { kind: "edge-bevel", labelKo: "후행 베벨", segments: 1, bevelWidthM: 0.03 },
      ]),
    ).toThrow(RangeError);
  });

  it("[P1-7~9] BOM NaN/Infinity 차단, 카탈로그 정본 조회·저작자·검수자 ID, SHA-256 정규화·구분자 주입 방어", () => {
    const partA = CLEAN_HUMAN_KITBASH_CATALOG[0]!;
    const partB = CLEAN_HUMAN_KITBASH_CATALOG[1]!;
    const aiPart = CLEAN_HUMAN_KITBASH_CATALOG.find((p) => p.provenance === "ai-assisted-remeshed")!;

    // P1-7: NaN / Infinity / 음수 / 소수 수량 모두 blocked + 유한 합계 유지
    for (const badQty of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
      const cert = buildKitbashRightsBomCertificate([{ partId: partA.id, quantity: badQty }], "씬");
      expect(cert.commercialClearance).toBe("blocked");
      expect(Number.isFinite(cert.totalPartInstances)).toBe(true);
      expect(Number.isFinite(cert.totalTriangles)).toBe(true);
    }

    // P1-8: 호출자가 commercialSafe=true로 위조해도 카탈로그 정본/라이선스/저작자 표기/검수자 ID로 판정
    const forgedPart = { ...partA, id: "forged-not-in-catalog", commercialSafe: true, licenseId: "CC0-1.0" };
    expect(
      buildKitbashRightsBomCertificate([{ part: forgedPart, quantity: 1 }], "위조").commercialClearance,
    ).toBe("blocked");

    const bareReviewAi = buildKitbashRightsBomCertificate(
      [{ partId: aiPart.id, quantity: 1, aiRemeshReviewed: true }],
      "검수자 누락",
    );
    expect(bareReviewAi.commercialClearance).toBe("review-required");
    const signedReviewAi = buildKitbashRightsBomCertificate(
      [{ partId: aiPart.id, quantity: 1, aiRemeshReviewed: true, aiRemeshReviewerId: "lead-art-01" }],
      "검수자 서명 완료",
    );
    expect(signedReviewAi.commercialClearance).toBe("cleared");

    const attrCatalog = [{ ...partA, attributionRequired: true }];
    const missingAttr = buildKitbashRightsBomCertificate([{ partId: partA.id, quantity: 1 }], "표기 누락", attrCatalog);
    expect(missingAttr.commercialClearance).toBe("review-required");

    // P1-9: 순수 SHA-256 표준 일치 + 순서 무관 + 구분자 주입 충돌 불가
    expect(sha256Hex("toonstudio-track26")).toBe(
      createHash("sha256").update("toonstudio-track26").digest("hex"),
    );
    const order1 = buildKitbashRightsBomCertificate([{ partId: partA.id, quantity: 2 }, { partId: partB.id, quantity: 1 }], "연회장");
    const order2 = buildKitbashRightsBomCertificate([{ partId: partB.id, quantity: 1 }, { partId: partA.id, quantity: 2 }], "연회장");
    expect(order1.integrityDigest).toBe(order2.integrityDigest);

    const injectedTitle = buildKitbashRightsBomCertificate([], `연회장|${partA.id}:2:human-authored-parametric:TOONSTUDIO-ORIGIN-COMMERCIAL-1.0`);
    expect(injectedTitle.integrityDigest).not.toBe(order1.integrityDigest);
  });

  it("[P1-10~12, P2-9~11] 로컬 폴백 자격 검증, NaN 예산·미검증 다양체, 재귀/프로토타입 시크릿 스캐너, 멀티컷·데시메이션", () => {
    // P1-10: requireAutoRig=true이고 클라우드 크레딧 0이면 로컬 대체가 우회 통과하지 않고 fail-closed
    const zeroCloud = DEFAULT_3D_PROVIDER_ADAPTERS.map((a) =>
      a.localZeroCost ? a : { ...a, availableCredits: 0 },
    );
    const rigBlocked = planAndEvaluate3dAssetPipeline({
      sceneId: "char-01",
      assetKind: "character",
      selectionMode: "auto",
      maxCreditBudget: 50,
      allowLocalParametricFallback: true,
      requireAutoRig: true,
      requirePartSegmentation: false,
      targetQuadCount: 8000,
      glbForgeProfileId: "mobile-hero",
      assetMetrics: { triangleCount: 50000, drawCalls: 3, fileSizeMb: 3, maxTextureResPx: 1024, materialSlots: 3, nonManifoldEdges: 0 },
      cutCount: 4,
      aspectPresetId: "9:16",
      targetInkPx: 1.5,
      adapters: zeroCloud,
    });
    expect(rigBlocked.stage1.status).toBe("fail-closed");
    expect(rigBlocked.overallStatus).toBe("fail-closed");
    expect(rigBlocked.stage2.autoRigEnabled).toBe(false);
    expect(rigBlocked.stage2.compatiblePoseCount).toBe(0);

    // P1-11: NaN 예산/메트릭 및 undefined nonManifoldEdges 차단 + P2-10: 150,001 삼각형 floor → 0.999(99%)
    const nanBudget = planAndEvaluate3dAssetPipeline({
      sceneId: "nan-test",
      assetKind: "background-prop",
      selectionMode: "auto",
      maxCreditBudget: Number.NaN,
      allowLocalParametricFallback: true,
      requireAutoRig: false,
      requirePartSegmentation: false,
      targetQuadCount: 4000,
      glbForgeProfileId: "mobile-hero",
      assetMetrics: { triangleCount: 150_001, drawCalls: 2, fileSizeMb: 2, maxTextureResPx: 1024, materialSlots: 2 },
      cutCount: 2,
      aspectPresetId: "16:9",
      targetInkPx: 1.5,
    });
    expect(nanBudget.stage1.status).toBe("fail-closed");
    expect(nanBudget.stage3.passed).toBe(false);
    const decimateRx = nanBudget.stage3.prescriptions.find((r) => r.kind === "decimate");
    expect(decimateRx?.numericTarget).toBe(0.999);
    expect(decimateRx?.detailKo).toContain("99%");
    expect(nanBudget.stage3.prescriptions.some((r) => r.kind === "repair-manifold")).toBe(true);

    expect(
      evaluateGlbForgeBudget("mobile-hero", {
        triangleCount: Number.NaN, drawCalls: 1, fileSizeMb: 1, maxTextureResPx: 512, materialSlots: 1, nonManifoldEdges: 0,
      }).passed,
    ).toBe(false);

    // P1-12: 재귀 키 워킹(중첩·배열·JWT·AKIA·sk-·JSON 키·프로토타입 은닉·undefined 차단)
    expect(() => assertManifestFreeOfSecrets(undefined)).toThrow();
    expect(() => assertManifestFreeOfSecrets({ nested: [{ apiKey: "anything" }] })).toThrow();
    expect(() => assertManifestFreeOfSecrets({ text: '"API_KEY":"abcdef123456"' })).toThrow();
    expect(() => assertManifestFreeOfSecrets({ val: "AKIAIOSFODNN7EXAMPLE" })).toThrow();
    expect(() => assertManifestFreeOfSecrets({ jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.sig12345678" })).toThrow();
    const protoHidden = Object.create({ secretToken: "hidden-in-proto" });
    expect(() => assertManifestFreeOfSecrets(protoHidden)).toThrow();

    // P2-9: 경로 이탈 sceneId · NaN cutCount · 미지원 화면비 차단 · 중복 패스 제거 · 해상도 비례 VRAM
    expect(() =>
      buildMultiCutBatchExtractionManifest({
        sceneId: "../../etc/passwd", cutCount: 2, aspectPresetId: "16:9", targetInkPx: 1.5, enabledPasses: ["line-art"],
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildMultiCutBatchExtractionManifest({
        sceneId: "ok-scene", cutCount: Number.NaN, aspectPresetId: "16:9", targetInkPx: 1.5, enabledPasses: ["line-art"],
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildMultiCutBatchExtractionManifest({
        sceneId: "ok-scene", cutCount: 2, aspectPresetId: "4:3" as never, targetInkPx: 1.5, enabledPasses: ["line-art"],
      }),
    ).toThrow(RangeError);

    const deduped = buildMultiCutBatchExtractionManifest({
      sceneId: "ok-scene",
      cutCount: 3,
      aspectPresetId: "21:9",
      targetInkPx: 1.5,
      enabledPasses: ["line-art", "line-art", "depth-linear"],
    });
    expect(deduped.enabledPasses).toEqual(["line-art", "depth-linear"]);
    expect(deduped.totalOutputFiles).toBe(6);
    const hdVram = buildMultiCutBatchExtractionManifest({
      sceneId: "ok-scene", cutCount: 3, aspectPresetId: "1:1", targetInkPx: 1.5, enabledPasses: ["line-art", "depth-linear"],
    }).estimatedVramMb;
    expect(deduped.estimatedVramMb).toBeGreaterThan(hdVram);
  });

  it("[P1-13~15, P2-1] De-light 해상도 비례 반경, 블랙포인트 보호, NaN/초과 크기 차단, 알파=0 헤일로 방지", () => {
    // P1-13: 256×256 텍스처에서 블러 반경이 8px 캡이 아니라 단변의 8%(~20px)로 비례 확장
    const size = 256;
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      rgba[i * 4] = 160;
      rgba[i * 4 + 1] = 140;
      rgba[i * 4 + 2] = 120;
      rgba[i * 4 + 3] = 255;
    }
    // P1-14: 순수 검은 잉크선(0,0,0) 블랙포인트 보호 + P2-1: 투명 픽셀(alpha=0) 보존
    rgba[0] = 0; rgba[1] = 0; rgba[2] = 0; rgba[3] = 255;
    rgba[4] = 255; rgba[5] = 0; rgba[6] = 0; rgba[7] = 0;

    const res = delightRgbAlbedos(rgba, size, size, { strength: 0.9 });
    expect(res.appliedBlurRadiusPx).toBe(Math.round(size * 0.08));
    expect(res.outputRgba[0]).toBe(0);
    expect(res.outputRgba[1]).toBe(0);
    expect(res.outputRgba[2]).toBe(0);
    expect(res.outputRgba[4]).toBe(255);
    expect(res.outputRgba[7]).toBe(0);

    // P1-15: NaN 옵션 및 16MP 초과 크기 fail-closed
    expect(() => delightRgbAlbedos(rgba, size, size, { strength: Number.NaN })).toThrow(RangeError);
    expect(() => delightRgbAlbedos(rgba, size, size, { blurRadiusPx: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => delightRgbAlbedos(new Uint8ClampedArray(0), 5000, 5000)).toThrow(RangeError);
    expect(MAX_DELIGHT_PIXEL_COUNT).toBe(4096 * 4096);
  });

  it("[P2-4, P2-12~18] 비정상 prop 안전 클램프, override reduced-motion 보호, 베벨+창문 동시 합성, 라이브 리전·Label-in-Name", () => {
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const origMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: (_t: string, cb: EventListenerOrEventListenerObject) => {
          if (typeof cb === "function") listeners.add(cb as (e: MediaQueryListEvent) => void);
        },
        removeEventListener: (_t: string, cb: EventListenerOrEventListenerObject) => {
          if (typeof cb === "function") listeners.delete(cb as (e: MediaQueryListEvent) => void);
        },
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => true,
      }) as MediaQueryList);

    try {
      // P2-12: initialTargetInkPx=0 / NaN 이어도 크래시하지 않고 안전 클램프
      render(<Studio3dModelingNprPanel initialTargetInkPx={0} initialReducedMotion={true} />);
      expect(screen.getByTestId("isotropic-verified-badge").textContent).toContain("통과");

      // P2-14: 명시적 initialReducedMotion=true가 matchMedia 이벤트로 덮어써지지 않음
      act(() => {
        for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent);
      });
      expect(screen.getByTestId("studio-3d-modeling-npr-panel").getAttribute("data-reduced-motion")).toBe("reduce");

      // P2-16: SVG forced-colors 고대비 스타일 포함 + P2-17: 라이브 리전 존재
      expect(screen.getByTestId("isotropic-outline-comparison-svg").innerHTML).toContain("forced-colors: active");
      expect(screen.getByTestId("outline-spread-readout").getAttribute("role")).toBe("status");

      // P2-4: 창문 뚫기 ON 상태에서 모서리 다듬기 토글 시 실제 삼각형 수가 변화
      fireEvent.click(screen.getAllByRole("tab")[1]!);
      const beforeTriText = screen.getByTestId("manifold-tri-vert-count").textContent;
      fireEvent.click(screen.getByRole("button", { name: /모서리 다듬기/ }));
      const afterTriText = screen.getByTestId("manifold-tri-vert-count").textContent;
      expect(afterTriText).not.toBe(beforeTriText);

      // P2-18: WCAG 2.5.3 Label-in-Name 검증 (보이는 "2개 추가" 문구가 aria-label에 포함)
      const addBtn = screen.getByRole("button", { name: /고딕 아치형 창문 모듈 BOM 2개 추가/ });
      expect(addBtn.textContent).toContain("2개 추가");
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});
