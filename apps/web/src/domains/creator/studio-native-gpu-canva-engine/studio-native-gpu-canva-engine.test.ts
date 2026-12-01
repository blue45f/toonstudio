// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  BUDGET_120HZ_MS,
  BUDGET_60HZ_MS,
  BinaryDeltaHistoryRing,
  GPU_INSTANCE_BYTE_STRIDE,
  GPU_INSTANCE_FLOAT_STRIDE,
  KOREAN_LINE_START_FORBIDDEN_CHARS,
  MAGIC_RESIZE_FORMATS,
  MAGIC_RESIZE_FORMAT_ORDER,
  MIN_READABLE_FONT_SIZE_PX,
  MOOD_PALETTE_ORDER,
  OffscreenCanvasRingController,
  SOA_NODE_BYTE_STRIDE,
  SoaSceneGraph,
  StudioNativeGpuCanvaPanel,
  WEBGPU_INSTANCED_SDF_WGSL,
  WEBTOON_PROMO_TEMPLATES,
  applyGroupRigidTransform,
  applyMagicResizeToSceneGraph,
  applyMoodPaletteRecolor,
  captureSoaNodeStates,
  computeBalloonLineChordWidth,
  computeMagicResizeReflow,
  createAdaptiveLodGovernorState,
  deserializeBinaryDeltaStep,
  evaluateAdaptiveLodGovernor,
  hitTestMarqueeObb,
  hitTestPointObb,
  instantiateWebtoonPromoTemplate,
  mergeRemoteBinaryDeltaConflictFree,
  oklchToLinearRgb,
  packSceneToGpuInstanceBuffer,
  runNativeGpuCanvaSelfCheck,
  serializeBinaryDeltaStep,
  solveSmartMagneticGuides,
  wrapKoreanTextInBalloonShape,
} from "./index";

afterEach(cleanup);

describe("1. WASM64-SoA 5,000-노드 씬 그래프 · 정확한 OBB 히트 테스트 · 그룹 강체 변환", () => {
  it("5,000개 노드를 64B/노드 연속 ArrayBuffer에 적재하고 45° 회전 OBB 포인트·마키 히트 테스트를 정확히 수행한다", () => {
    const graph = new SoaSceneGraph(5_120);
    expect(graph.backingBuffer.byteLength).toBe(5_120 * SOA_NODE_BYTE_STRIDE);
    expect(graph.layout.storageLayout).toBe("columnar-soa");
    expect(graph.layout.bytesPerNodeLogical).toBe(64);
    expect(graph.layout.wasm64ColumnAligned).toBe(true);
    expect(graph.layout.requiresInterleavePackForGpu).toBe(true);

    // 4,998개 배경 격자 노드 삽입
    for (let i = 0; i < 4_998; i += 1) {
      const col = i % 100;
      const row = Math.floor(i / 100);
      const idx = graph.insertNode({
        kind: "panel",
        x: 2_000 + col * 40,
        y: 2_000 + row * 40,
        width: 30,
        height: 30,
        zOrder: i,
      });
      expect(idx).toBeGreaterThanOrEqual(0);
    }

    // 원점 근처 45° 회전된 가느다란 막대(200×40, 중심 (200, 200)) + 상위 zOrder 겹침 노드
    const rotLow = graph.insertNode({
      kind: "artwork-frame",
      x: 100,
      y: 180,
      width: 200,
      height: 40,
      rotationRad: Math.PI / 4,
      zOrder: 6_000,
    });
    const rotTop = graph.insertNode({
      kind: "speech-balloon",
      x: 170,
      y: 170,
      width: 60,
      height: 60,
      rotationRad: 0,
      zOrder: 6_500,
    });
    expect(graph.activeCount).toBe(5_000);

    // 겹침 중심 (200, 200) -> zOrder가 높은 rotTop 우선 선택
    const topHit = hitTestPointObb(graph, 200, 200);
    expect(topHit?.nodeIndex).toBe(rotTop);

    // 45° 회전된 막대의 장축 위 (200 + 60*cos45, 200 + 60*sin45) -> rotLow 정확 히트
    const onRotatedBarX = 200 + 60 * Math.SQRT1_2;
    const onRotatedBarY = 200 + 60 * Math.SQRT1_2;
    expect(hitTestPointObb(graph, onRotatedBarX, onRotatedBarY)?.nodeIndex).toBe(rotLow);

    // AABB 모서리에는 들어가지만 실제 회전 OBB 바깥인 점 (265, 135) -> 미스(오탐 0)
    expect(hitTestPointObb(graph, 265, 135)).toBeNull();

    // SAT 마키: 회전 막대의 빈 모서리 영역만 긁으면 rotLow가 잡히지 않아야 한다
    expect(hitTestMarqueeObb(graph, { x: 255, y: 125, width: 25, height: 25 })).toEqual([]);

    // SAT 마키: 막대 장축 끝단을 걸치면 rotLow가 정확히 선택된다
    expect(hitTestMarqueeObb(graph, { x: onRotatedBarX - 4, y: onRotatedBarY - 4, width: 8, height: 8 })).toEqual([rotLow]);

    // contained 모드: rotTop만 완전히 감싸는 사각형
    expect(hitTestMarqueeObb(graph, { x: 165, y: 165, width: 70, height: 70 }, { mode: "contained" })).toEqual([rotTop]);
  });

  it("중첩 그룹의 피벗 기준 강체 변환(회전·스케일·이동)을 모든 자손 노드에 정확히 반영한다", () => {
    const graph = new SoaSceneGraph(32);
    const groupIdx = graph.insertNode({ kind: "group", x: 100, y: 100, width: 100, height: 100 }); // pivot (150, 150)
    const childIdx = graph.insertNode({ kind: "panel", x: 190, y: 140, width: 20, height: 20, parentIndex: groupIdx }); // center (200, 150), rel (+50, 0)
    const grandChildIdx = graph.insertNode({ kind: "sticker", x: 195, y: 145, width: 10, height: 10, parentIndex: childIdx });

    const res = applyGroupRigidTransform(graph, groupIdx, {
      rotateDeltaRad: Math.PI / 2,
      scaleFactor: 2,
      translateX: 10,
      translateY: -20,
    });
    expect(res.ok).toBe(true);
    expect(res.affectedIndices).toEqual([groupIdx, childIdx, grandChildIdx]);

    // rel (+50, 0) * 2 -> (+100, 0) rotated +90° -> (0, +100) + pivot(150,150) + (10,-20) = (160, 230)
    const childCx = (graph.x[childIdx] ?? 0) + (graph.width[childIdx] ?? 0) * 0.5;
    const childCy = (graph.y[childIdx] ?? 0) + (graph.height[childIdx] ?? 0) * 0.5;
    expect(childCx).toBeCloseTo(160, 3);
    expect(childCy).toBeCloseTo(230, 3);
    expect(graph.width[childIdx]).toBeCloseTo(40, 3);
    expect(graph.rotationRad[childIdx]).toBeCloseTo(Math.PI / 2, 4);
    expect(graph.width[grandChildIdx]).toBeCloseTo(20, 3);
  });
});

describe("2. 0ms 바이너리 델타 실행 취소 링 · 체크섬 직렬화 · 충돌 없는 동기화", () => {
  it("500개 노드 중 실제 변경된 2개만 델타로 기록하고 undo/redo·분기 절단·체크섬·충돌 병합을 수행한다", () => {
    const graph = new SoaSceneGraph(512);
    const allIndices: number[] = [];
    for (let i = 0; i < 500; i += 1) {
      allIndices.push(graph.insertNode({ kind: "panel", x: i * 10, y: 0, width: 50, height: 50, zOrder: i }));
    }

    const ring = new BinaryDeltaHistoryRing(32);
    const before1 = captureSoaNodeStates(graph, allIndices);
    graph.x[10] = 777;
    graph.colorL[25] = 0.42;
    const step1 = ring.commitDelta(graph, before1, "move-two-nodes", 1_000);
    expect(step1).not.toBeNull();
    expect(step1?.indices.length).toBe(2);
    expect(Array.from(step1?.indices ?? [])).toEqual([10, 25]);

    // 변경 없는 커밋은 null 반환(무할당)
    expect(ring.commitDelta(graph, captureSoaNodeStates(graph, [10, 25]), "noop")).toBeNull();

    // Undo / Redo 정확 복원
    expect(ring.undo(graph)?.stepSeq).toBe(1);
    expect(graph.x[10]).toBeCloseTo(100, 4);
    expect(graph.colorL[25]).toBeCloseTo(0.94, 4);
    expect(ring.redoDepth).toBe(1);

    expect(ring.redo(graph)?.stepSeq).toBe(1);
    expect(graph.x[10]).toBeCloseTo(777, 4);
    expect(graph.colorL[25]).toBeCloseTo(0.42, 4);

    // Undo 후 새 커밋 시 Redo 분기 절단
    ring.undo(graph);
    const before2 = captureSoaNodeStates(graph, [10]);
    graph.x[10] = 888;
    const step2 = ring.commitDelta(graph, before2, "branch-override", 2_000);
    expect(step2).not.toBeNull();
    expect(ring.redoDepth).toBe(0);

    // 바이너리 직렬화/역직렬화 + 변조 체크섬 fail-closed 차단
    const packet = serializeBinaryDeltaStep(step1!);
    const decoded = deserializeBinaryDeltaStep(packet, graph.capacity);
    expect(decoded.ok).toBe(true);
    expect(Array.from(decoded.step?.indices ?? [])).toEqual([10, 25]);

    const corrupted = new Uint8Array(packet);
    corrupted[20] = (corrupted[20] ?? 0) ^ 0xff;
    expect(deserializeBinaryDeltaStep(corrupted, graph.capacity)).toEqual({ ok: false, errorCode: "checksum-mismatch" });

    // 오프라인→온라인 충돌 없는 병합(별도 피어 기준: 노드 10은 더 높은 로컬 리비전 99로 보존, 노드 25는 즉시 반영)
    const peerB = new SoaSceneGraph(512, "peer-b");
    for (let i = 0; i < 500; i += 1) {
      peerB.insertNode({ kind: "panel", x: i * 10, y: 0, width: 50, height: 50, zOrder: i });
    }
    peerB.x[10] = 888;
    peerB.revision[10] = 99;
    const merged = mergeRemoteBinaryDeltaConflictFree(peerB, decoded.step!, new Set([10]));
    expect(merged.conflictedIndices).toEqual([10]);
    expect(merged.appliedIndices).toEqual([25]);
    expect(peerB.x[10]).toBeCloseTo(888, 4);
    expect(peerB.colorL[25]).toBeCloseTo(0.42, 4);
  });
});

describe("3. 스마트 자석 스냅 · 등간격(gapA ≈ gapB) 감지 솔버", () => {
  it("이웃 경계·중심선·캔버스 여백·웹툰 세로 거터 및 중앙/연속 등간격을 단일 패스로 감지한다", () => {
    const canvas = { width: 800, height: 1200, marginPx: 32, gutterPx: 24 };

    // 1) 캔버스 여백(32px) + 이웃 웹툰 거터(200 + 24 = 224px) 스냅
    const gutterSnap = solveSmartMagneticGuides(
      { x: 35, y: 221, width: 200, height: 100 },
      [{ nodeIndex: 0, x: 32, y: 100, width: 200, height: 100 }],
      canvas,
    );
    expect(gutterSnap.didSnapX).toBe(true);
    expect(gutterSnap.didSnapY).toBe(true);
    expect(gutterSnap.snappedX).toBe(32);
    expect(gutterSnap.snappedY).toBe(224);
    expect(gutterSnap.guides.some((g) => g.kind === "webtoon-gutter")).toBe(true);

    // 2) 좌/우 두 이웃 사이 중앙 등간격 감지 (L: [100..200], R: [400..500], width 100 -> ideal x=250, gap=50px)
    const betweenSnap = solveSmartMagneticGuides(
      { x: 252, y: 100, width: 100, height: 80 },
      [
        { nodeIndex: 1, x: 100, y: 100, width: 100, height: 80 },
        { nodeIndex: 2, x: 400, y: 100, width: 100, height: 80 },
      ],
      canvas,
    );
    expect(betweenSnap.snappedX).toBeCloseTo(250, 4);
    expect(betweenSnap.equalSpacingGuides).toHaveLength(1);
    expect(betweenSnap.equalSpacingGuides[0]?.label).toBe("50px");

    // 3) 세로 연속 등간격 감지 (A: y 100..200, B: y 240..340, gap=40px -> Dragged near 382 -> snaps to 380)
    const sequentialSnap = solveSmartMagneticGuides(
      { x: 100, y: 382, width: 200, height: 100 },
      [
        { nodeIndex: 3, x: 100, y: 100, width: 200, height: 100 },
        { nodeIndex: 4, x: 100, y: 240, width: 200, height: 100 },
      ],
      canvas,
    );
    expect(sequentialSnap.snappedY).toBeCloseTo(380, 4);
    expect(sequentialSnap.equalSpacingGuides.some((g) => g.axis === "y" && g.label === "40px")).toBe(true);
  });
});

describe("4. 4대 크리에이터 포맷 매직 리사이즈 리플로우 · 비율 보호 · 겹침/이탈 방지", () => {
  it("웹툰 세로·인스타 4:5·쇼츠 9:16·단행본 B5 전 포맷에서 히어로 비율, 최소 12px 글꼴, 무클리핑·무겹침을 보장한다", () => {
    const overlappingInputs = [
      { nodeIndex: 0, kind: "panel" as const, x: 32, y: 32, width: 736, height: 2336 },
      { nodeIndex: 1, kind: "artwork-frame" as const, x: 100, y: 200, width: 600, height: 450, protectAspectRatio: true },
      { nodeIndex: 2, kind: "speech-balloon" as const, x: 60, y: 780, width: 420, height: 220, fontSizePx: 14 },
      { nodeIndex: 3, kind: "speech-balloon" as const, x: 80, y: 800, width: 420, height: 220, fontSizePx: 10 },
    ];

    for (const fmt of MAGIC_RESIZE_FORMAT_ORDER) {
      const spec = MAGIC_RESIZE_FORMATS[fmt];
      const reflow = computeMagicResizeReflow({ width: 800, height: 2400 }, fmt, overlappingInputs);
      expect(reflow.targetWidth).toBe(spec.width);
      expect(reflow.targetHeight).toBe(spec.height);
      expect(reflow.diagnostics.clippedNodeCount).toBe(0);
      expect(reflow.diagnostics.remainingBalloonOverlaps).toBe(0);
      expect(reflow.diagnostics.minFontSizePx).toBeGreaterThanOrEqual(MIN_READABLE_FONT_SIZE_PX);
      expect(reflow.diagnostics.maxAspectDrift).toBeLessThan(1e-3);

      const hero = reflow.nodes.find((n) => n.nodeIndex === 1);
      expect(hero?.aspectRatioPreserved).toBe(true);
      expect((hero?.width ?? 0) / (hero?.height ?? 1)).toBeCloseTo(600 / 450, 3);
    }

    // 실제 SoA 씬 그래프 인플레이스 매직 리사이즈 검증
    const inst = instantiateWebtoonPromoTemplate("hiatus-notice", "webtoon-vertical", "sunset");
    const applied = applyMagicResizeToSceneGraph(inst.graph, { width: inst.canvasWidth, height: inst.canvasHeight }, "print-b5");
    expect(applied.targetWidth).toBe(1820);
    expect(applied.targetHeight).toBe(2570);
    expect(applied.diagnostics.clippedNodeCount).toBe(0);
  });
});

describe("5. 한국어 keep-all 어절 · 행두 금칙(禁則) · 말풍선 현폭 줄바꿈 엔진", () => {
  it("타원·둥근 사각·폭발형 말풍선 현폭을 정확히 계산하고 어절 보존·금칙 준수·정직한 넘침 감지를 수행한다", () => {
    // 타원 현폭 공식 검증: 2 * rx * sqrt(1 - yNorm^2)
    const centerChord = computeBalloonLineChordWidth("ellipse", 300, 160, 0);
    const midChord = computeBalloonLineChordWidth("ellipse", 300, 160, 0.6);
    const burstChord = computeBalloonLineChordWidth("burst", 300, 160, 0);
    expect(centerChord).toBeCloseTo(300, 4);
    expect(midChord).toBeCloseTo(300 * Math.sqrt(1 - 0.36), 4);
    expect(burstChord).toBeCloseTo(300 * 0.78, 4);
    expect(midChord).toBeLessThan(centerChord);

    // 금칙 문자(.,!?)]:;…~)가 단독 공백 뒤에 와도 다음 줄 맨 앞에 절대 나오지 않는다
    const dialogue = "잠깐만요 ! 여기서 멈추면 안 돼요 … 정말 괜찮겠어요 ? 끝까지 가봅시다 .";
    const forbiddenSet = new Set(Array.from(KOREAN_LINE_START_FORBIDDEN_CHARS));
    for (const shape of ["ellipse", "rounded-rect", "burst"] as const) {
      const wrapped = wrapKoreanTextInBalloonShape(dialogue, { shape, width: 280, height: 180, fontSizePx: 16 });
      expect(wrapped.lines.length).toBeGreaterThan(0);
      expect(wrapped.forbiddenStartViolations).toBe(0);
      for (const line of wrapped.lines) {
        const first = Array.from(line.text)[0] ?? "";
        expect(forbiddenSet.has(first)).toBe(false);
      }
    }

    // 한국어 어절(keep-all) 보존: "아틀리에의"가 중간에 쪼개지지 않고 다음 줄로 넘어간다
    const keepAllRes = wrapKoreanTextInBalloonShape("별빛 아틀리에의 마지막 조율사", {
      shape: "rounded-rect",
      width: 150,
      height: 160,
      paddingX: 12,
      paddingY: 12,
      fontSizePx: 16,
    });
    expect(keepAllRes.overflowed).toBe(false);
    expect(keepAllRes.lines.some((l) => l.text.includes("아틀리에의"))).toBe(true);

    // 정직한 넘침(overflow) 플래그 검증
    const overflowRes = wrapKoreanTextInBalloonShape(
      "아주 긴 대사가 작은 타원 말풍선 안에 모두 들어가지 못할 때는 절대로 대사를 조용히 잘라먹지 않고 정직하게 넘침 상태와 남은 텍스트를 보고해야 합니다.",
      { shape: "ellipse", width: 140, height: 76, fontSizePx: 16 },
    );
    expect(overflowRes.overflowed).toBe(true);
    expect(overflowRes.overflowText.length).toBeGreaterThan(0);
    expect(overflowRes.recommendedScaleFactor).toBeLessThan(1);
  });
});

describe("6. Direct WebGPU 64B 인스턴스 패커 · WGSL 셰이더 · 120Hz 어댑티브 LOD · 무드 리컬러", () => {
  it("OKLCH→선형 RGB 변환, 프러스텀 컬링, 64B 스트라이드, 단일 드로우콜 및 3중 링을 검증한다", () => {
    const white = oklchToLinearRgb(1, 0, 0);
    const black = oklchToLinearRgb(0, 0, 0);
    const warm = oklchToLinearRgb(0.72, 0.185, 42);
    expect(white.r).toBeCloseTo(1, 3);
    expect(white.g).toBeCloseTo(1, 3);
    expect(white.b).toBeCloseTo(1, 3);
    expect(black.r).toBe(0);
    expect(warm.r).toBeGreaterThan(warm.b);

    const graph = new SoaSceneGraph(64);
    graph.insertNode({ kind: "panel", x: 10, y: 10, width: 100, height: 100, zOrder: 20, colorL: 0.9, colorC: 0.05, colorH: 80 });
    graph.insertNode({ kind: "speech-balloon", x: 40, y: 40, width: 120, height: 80, zOrder: 5, colorL: 0.99, colorC: 0, colorH: 0 });
    // 뷰포트 바깥 노드(컬링 대상) + 비가시 노드(컬링 대상)
    graph.insertNode({ kind: "sticker", x: 5_000, y: 5_000, width: 60, height: 60, zOrder: 30 });
    graph.insertNode({ kind: "panel", x: 20, y: 20, width: 80, height: 80, visible: false, zOrder: 1 });

    const scratch = new Float32Array(64 * GPU_INSTANCE_FLOAT_STRIDE);
    const packed = packSceneToGpuInstanceBuffer(
      graph,
      { x: 0, y: 0, width: 800, height: 600, paddingPx: 16 },
      { lodWeight: 1, scratchBuffer: scratch },
    );

    expect(packed.visibleCount).toBe(2);
    expect(packed.culledCount).toBe(2);
    expect(packed.strideBytes).toBe(GPU_INSTANCE_BYTE_STRIDE);
    expect(packed.bytesPacked).toBe(2 * 64);
    expect(packed.drawCalls).toBe(1);
    expect(packed.buffer.buffer).toBe(scratch.buffer); // 제로-GC 재사용 버퍼 확인
    // Z-Order 정렬 확인: z=5 노드(speech-balloon, kindCode=2)가 먼저 패킹되어야 함
    expect(packed.buffer[7]).toBe(2);
    expect(packed.buffer[GPU_INSTANCE_FLOAT_STRIDE + 7]).toBe(0);

    // OffscreenCanvas 3중 링 상태 전이 검증
    const ring = new OffscreenCanvasRingController();
    const slot1 = ring.commitPackedFrame(packed, { x: 0, y: 0, width: 800, height: 600 });
    expect(slot1.frameSeq).toBe(1);
    expect(slot1.role).toBe("front");
    expect(ring.getTelemetry().slots).toHaveLength(3);
  });

  it("WGSL 셰이더 구문 구조, 120Hz/60Hz 어댑티브 LOD 강등·50ms 복구, 4종 무드·템플릿 및 자가 진단을 검증한다", () => {
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("struct SceneInstance");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@group(0) @binding(0) var<uniform>");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@group(0) @binding(1) var<storage, read>");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@vertex");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("fn vs_main");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@fragment");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("fn fs_main");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("sdRoundedBox");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("sdEllipse");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("halftoneDotMask");

    // 120Hz LOD 거버너: 비인터랙션 상태에서는 느린 프레임이어도 절대 강등하지 않음
    const state120 = createAdaptiveLodGovernorState(120);
    expect(state120.budgetMs).toBeCloseTo(BUDGET_120HZ_MS, 3);
    expect(createAdaptiveLodGovernorState(60).budgetMs).toBeCloseTo(BUDGET_60HZ_MS, 3);

    const idleSlow = evaluateAdaptiveLodGovernor(state120, {
      frameTimeMs: 22,
      isInteracting: false,
      msSincePointerSettle: 0,
      nowMs: 10,
    });
    expect(idleSlow.lodTier).toBe("full-fidelity");
    expect(idleSlow.disableBlur).toBe(false);

    // 활성 드래그/줌 중 8.33ms 초과 시 interactive-fast 강등
    const dragOver = evaluateAdaptiveLodGovernor(idleSlow.nextState, {
      frameTimeMs: 11.5,
      isInteracting: true,
      msSincePointerSettle: 0,
      nowMs: 25,
    });
    expect(dragOver.lodTier).toBe("interactive-fast");
    expect(dragOver.disableBlur).toBe(true);
    expect(dragOver.disableHeavyShadows).toBe(true);
    expect(dragOver.textureScale).toBe(0.5);

    // 포인터 정지 후 50ms 이내 full-fidelity 복구
    const settled = evaluateAdaptiveLodGovernor(dragOver.nextState, {
      frameTimeMs: 4.2,
      isInteracting: false,
      msSincePointerSettle: 50,
      nowMs: 75,
    });
    expect(settled.lodTier).toBe("full-fidelity");
    expect(settled.disableBlur).toBe(false);
    expect(settled.textureScale).toBe(1);

    // 4종 템플릿 + 4종 무드 리컬러(흑백 채도 0)
    expect(WEBTOON_PROMO_TEMPLATES).toHaveLength(4);
    for (const tpl of WEBTOON_PROMO_TEMPLATES) {
      const inst = instantiateWebtoonPromoTemplate(tpl.id);
      for (const mood of MOOD_PALETTE_ORDER) {
        const res = applyMoodPaletteRecolor(inst.graph, mood);
        expect(res.updatedCount).toBe(inst.graph.activeCount);
        if (mood === "noir-mono") {
          for (const idx of inst.graph.listActiveIndices()) {
            expect(inst.graph.colorC[idx]).toBe(0);
          }
        }
      }
    }

    const report = runNativeGpuCanvaSelfCheck();
    expect(report.ok).toBe(true);
    expect(report.checks.every((c) => c.ok)).toBe(true);
  });
});

describe("7. NaN·Infinity Fail-Closed 방어 불변식", () => {
  it("비정상 수치(NaN, Infinity, 음수 크기)가 입력돼도 NaN 전파 없이 안전하게 차단·폴백한다", () => {
    const graph = new SoaSceneGraph(16);
    expect(graph.insertNode({ kind: "panel", x: Number.NaN, y: 0, width: 100, height: 100 })).toBe(-1);
    expect(graph.insertNode({ kind: "panel", x: 0, y: 0, width: -10, height: 100 })).toBe(-1);
    expect(graph.insertNode({ kind: "panel", x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 100 })).toBe(-1);

    const okNode = graph.insertNode({ kind: "panel", x: 10, y: 10, width: 100, height: 100 });
    expect(hitTestPointObb(graph, Number.NaN, 50)).toBeNull();
    expect(hitTestMarqueeObb(graph, { x: 0, y: 0, width: Number.NaN, height: 100 })).toEqual([]);
    expect(applyGroupRigidTransform(graph, okNode, { scaleFactor: Number.NaN }).ok).toBe(false);
    expect(applyGroupRigidTransform(graph, okNode, { scaleFactor: -2 }).ok).toBe(false);

    const snap = solveSmartMagneticGuides(
      { x: Number.NaN, y: 10, width: 100, height: 100 },
      [],
      { width: 800, height: 600 },
    );
    expect(snap.didSnapX).toBe(false);
    expect(Number.isFinite(snap.snappedX)).toBe(true);

    const reflow = computeMagicResizeReflow(
      { width: Number.NaN, height: Number.POSITIVE_INFINITY },
      "insta-4x5",
      [{ nodeIndex: 0, kind: "panel", x: Number.NaN, y: 0, width: 100, height: 100 }],
    );
    expect(reflow.nodes).toHaveLength(0);

    const wrap = wrapKoreanTextInBalloonShape("테스트 대사", { shape: "ellipse", width: Number.NaN, height: 100 });
    expect(wrap.overflowed).toBe(true);

    const lin = oklchToLinearRgb(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    expect(Number.isFinite(lin.r) && Number.isFinite(lin.g) && Number.isFinite(lin.b)).toBe(true);

    const pack = packSceneToGpuInstanceBuffer(graph, { x: 0, y: 0, width: Number.NaN, height: 600 });
    expect(pack.visibleCount).toBe(0);
    expect(pack.drawCalls).toBe(0);

    const lod = evaluateAdaptiveLodGovernor(createAdaptiveLodGovernorState(120), {
      frameTimeMs: Number.NaN,
      isInteracting: true,
      msSincePointerSettle: Number.POSITIVE_INFINITY,
    });
    expect(Number.isFinite(lod.rollingAvgMs)).toBe(true);
  });
});

describe("8. Calm Atelier UI 상호작용 및 정적 위생 가드", () => {
  it("포맷 전환·무드 리컬러·템플릿 교체·스마트 스냅 120Hz 드래그·WGSL 규격 펼침이 즉시 반응한다", () => {
    render(createElement(StudioNativeGpuCanvaPanel));

    expect(screen.getByTestId("metric-draw-calls").textContent).toContain("1 (64B/노드)");
    expect(screen.getByTestId("metric-lod-tier").textContent).toBe("full-fidelity");

    // 4대 포맷 매직 리사이즈 클릭
    fireEvent.click(screen.getByRole("button", { name: "단행본 B5" }));
    expect(screen.getByText("1820 × 2570px")).toBeTruthy();

    // 무드 리컬러 클릭
    const noirBtn = screen.getByRole("button", { name: "흑백" });
    fireEvent.click(noirBtn);
    expect(noirBtn.getAttribute("aria-pressed")).toBe("true");

    // 템플릿 전환
    const tplSelect = screen.getByLabelText("웹툰 공지·홍보 템플릿") as HTMLSelectElement;
    fireEvent.change(tplSelect, { target: { value: "launch-thumbnail" } });
    expect(tplSelect.value).toBe("launch-thumbnail");

    // 자석 스냅 · 120Hz 드래그 토글 -> interactive-fast 전환 확인
    fireEvent.click(screen.getByRole("button", { name: /자석 스냅 · 120Hz 드래그/u }));
    expect(screen.getByTestId("metric-lod-tier").textContent).toBe("interactive-fast");

    // WGSL/WASM64 규격 <details> 존재 확인
    expect(screen.getByText(/WGSL 셰이더/u)).toBeTruthy();
  });

  it("모든 프로덕션 파일이 원시 색상·transition-all·웹 스토리지·네트워크 호출·680줄 상한 위생 규율을 통과한다", () => {
    const dir = path.resolve(import.meta.dirname);
    const prodFiles = fs
      .readdirSync(dir)
      .filter((name) => /\.(?:ts|tsx)$/u.test(name) && !name.includes(".test."))
      .sort();
    expect(prodFiles.length).toBeGreaterThanOrEqual(5);
    const rawHexRe = /#[0-9a-fA-F]{3,8}\b/u;
    const rawRgbHslRe = /\b(?:rgba?|hsla?)\s*\(/u;
    const transitionAllRe = /\btransition-all\b/u;
    const webStorageRe = /\b(?:localStorage|sessionStorage)\b/u;
    const networkCallRe = /\b(?:fetch\s*\(|XMLHttpRequest|new\s+WebSocket)\b/u;

    for (const file of prodFiles) {
      const content = fs.readFileSync(path.join(dir, file), "utf8");
      const lineCount = content.split("\n").length;
      expect(lineCount, `${file} exceeds 680 lines (${lineCount})`).toBeLessThanOrEqual(680);
      expect(rawHexRe.test(content), `${file} contains raw hex color`).toBe(false);
      expect(rawRgbHslRe.test(content), `${file} contains raw rgb/hsl color`).toBe(false);
      expect(transitionAllRe.test(content), `${file} contains transition-all`).toBe(false);
      expect(webStorageRe.test(content), `${file} accesses Web Storage`).toBe(false);
      expect(networkCallRe.test(content), `${file} performs network I/O`).toBe(false);
    }

    const panelSrc = fs.readFileSync(path.join(dir, "StudioNativeGpuCanvaPanel.tsx"), "utf8");
    expect(panelSrc).toContain("min-h-11");
    expect(panelSrc).toContain("[word-break:keep-all]");
    expect(panelSrc).toContain("tabular-nums");
  });
});
