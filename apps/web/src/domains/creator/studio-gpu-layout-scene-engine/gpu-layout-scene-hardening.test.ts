// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  BINARY_DELTA_MAGIC,
  BINARY_DELTA_VERSION,
  BUDGET_120HZ_MS,
  BUDGET_60HZ_MS,
  BinaryDeltaHistoryRing,
  DELTA_FLOAT_PAYLOAD_SIZE,
  GPU_INSTANCE_FLOAT_STRIDE,
  GPU_SHADOW_QUAD_PADDING_PX,
  KOREAN_LINE_START_FORBIDDEN_CHARS,
  LOD_UPGRADE_HYSTERESIS_MS,
  MAX_NODE_DIMENSION,
  MAX_WORLD_COORD,
  NODE_FLAG_ACTIVE,
  NODE_FLAG_SELECTED,
  NODE_FLAG_VISIBLE,
  NO_PARENT_INDEX,
  SoaSceneGraph,
  WEBGPU_INSTANCED_SDF_WGSL,
  applyGroupRigidTransform,
  applyMagicResizeToSceneGraph,
  applyMoodPaletteRecolor,
  captureSoaNodeStates,
  computeFnv1a32,
  computeMagicResizeReflow,
  createAdaptiveLodGovernorState,
  deserializeBinaryDeltaStep,
  evaluateAdaptiveLodGovernor,
  extractSnapNeighborsFromScene,
  instantiateWebtoonPromoTemplate,
  measureKoreanTextWidthPx,
  mergeRemoteBinaryDeltaConflictFree,
  oklchToLinearRgb,
  packSceneToGpuInstanceBuffer,
  serializeBinaryDeltaStep,
  solveSmartMagneticGuides,
  wrapKoreanTextInBalloonShape,
  type BinaryDeltaStep,
} from "./index";

/** FNV-1a 체크섬이 유효한 임의 변조 v2 델타 패킷을 생성하는 테스트 헬퍼. */
function buildCraftedV2Packet(record: {
  idx: number;
  rev: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  flags: number;
  kind: number;
  parent: number;
  peerId?: string;
}): Uint8Array {
  const peer = record.peerId ?? "peer-evil";
  const peerBytes = new Uint8Array(Array.from(peer, (c) => c.charCodeAt(0)));
  const paddedPeer = Math.ceil(peerBytes.length / 4) * 4;
  const recordBytes = 8 + DELTA_FLOAT_PAYLOAD_SIZE * 4 + 12;
  const totalBytes = 20 + paddedPeer + recordBytes + 4;
  const bytes = new Uint8Array(totalBytes);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, BINARY_DELTA_MAGIC, true);
  view.setUint32(4, BINARY_DELTA_VERSION, true);
  view.setUint32(8, 1, true);
  view.setUint32(12, 1, true);
  view.setUint32(16, peerBytes.length, true);
  bytes.set(peerBytes, 20);
  let off = 20 + paddedPeer;
  view.setUint32(off, record.idx >>> 0, true);
  view.setUint32(off + 4, record.rev >>> 0, true);
  off += 8;
  const floats = [record.x ?? 10, record.y ?? 20, record.w ?? 100, record.h ?? 80, 0, 1, 1, 0.9, 0.02, 80, 10, 2];
  for (let i = 0; i < DELTA_FLOAT_PAYLOAD_SIZE; i += 1) {
    view.setFloat32(off + i * 4, floats[i] ?? 0, true);
  }
  off += DELTA_FLOAT_PAYLOAD_SIZE * 4;
  view.setUint32(off, record.flags >>> 0, true);
  view.setUint32(off + 4, record.kind >>> 0, true);
  view.setUint32(off + 8, record.parent >>> 0, true);
  view.setUint32(totalBytes - 4, computeFnv1a32(bytes, totalBytes - 4), true);
  return bytes;
}

describe("P0-1 & Shader P2: WGSL 예약어 제거 · @interpolate(flat) · sdEllipse 원점 · 24px 섀도우 패딩 · P1-3 말풍선 형태 일치", () => {
  it("WGSL에 예약어 meta가 전무하고 inst_meta, flat 정수 varying, sdEllipse 원점 가드, sdBurstBalloon, 24px 섀도우 확장을 포함한다", () => {
    expect(/\bmeta\b/u.test(WEBGPU_INSTANCED_SDF_WGSL)).toBe(false);
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("inst_meta: vec4<f32>");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@interpolate(flat) geom: vec4<f32>");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@interpolate(flat) inst_flags: u32");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@interpolate(flat) inst_kind: u32");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("@interpolate(flat) balloon_shape: u32");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("if (k0 < 1e-4)");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("return -min(safeR.x, safeR.y);");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("fn sdBurstBalloon");
    expect(WEBGPU_INSTANCED_SDF_WGSL).toContain("const SHADOW_QUAD_PAD_PX: f32 = 24.0;");
  });

  it("P1-3 말풍선 형태 코드(0/1/2)를 inst_meta.z에 패킹하고 24px 섀도우 컬링 패딩 및 제로-할당 스크래치를 일치시킨다", () => {
    const graph = new SoaSceneGraph(32);
    graph.insertNode({ kind: "speech-balloon", x: 50, y: 50, width: 120, height: 80, zOrder: 1, balloonShape: "ellipse" });
    graph.insertNode({ kind: "speech-balloon", x: 200, y: 50, width: 120, height: 80, zOrder: 2, balloonShape: "rounded-rect" });
    graph.insertNode({ kind: "speech-balloon", x: 350, y: 50, width: 120, height: 80, zOrder: 3, balloonShape: "burst" });
    // 뷰포트 오른쪽 바깥 20px 떨어진 위치(paddingPx=0): 섀도우 있음은 가시, 없음은 컬링되어야 함
    graph.insertNode({ kind: "panel", x: 820, y: 50, width: 80, height: 80, zOrder: 4, shadow: true });
    graph.insertNode({ kind: "panel", x: 820, y: 200, width: 80, height: 80, zOrder: 5, shadow: false });

    const scratchF32 = new Float32Array(32 * GPU_INSTANCE_FLOAT_STRIDE);
    const scratchU32 = new Uint32Array(32);
    const packed = packSceneToGpuInstanceBuffer(
      graph,
      { x: 0, y: 0, width: 800, height: 600, paddingPx: 0 },
      { scratchBuffer: scratchF32, scratchIndexBuffer: scratchU32 },
    );

    expect(GPU_SHADOW_QUAD_PADDING_PX).toBe(24);
    expect(packed.visibleCount).toBe(4);
    expect(packed.culledCount).toBe(1);
    expect(packed.buffer.buffer).toBe(scratchF32.buffer);
    expect(packed.sortedNodeIndices.buffer).toBe(scratchU32.buffer);
    // inst_meta.z (offset 14) = 0(ellipse), 1(rounded-rect), 2(burst)
    expect(packed.buffer[14]).toBe(0);
    expect(packed.buffer[GPU_INSTANCE_FLOAT_STRIDE + 14]).toBe(1);
    expect(packed.buffer[GPU_INSTANCE_FLOAT_STRIDE * 2 + 14]).toBe(2);
  });
});

describe("P0-2: Undo/Redo/Merge 슬롯 장부(activeCount·highWaterMark) 및 메타데이터 원자 복원", () => {
  it("Repro A: 빈 그래프에 슬롯 5 원격 병합 후 insertNode 6회가 슬롯 5를 덮어쓰지 않고 clear→redo도 장부를 복구한다", () => {
    const src = new SoaSceneGraph(32, "peer-a");
    for (let i = 0; i < 6; i += 1) {
      src.insertNode({ kind: "panel", x: i * 100, y: 10, width: 80, height: 80 });
    }
    const ring = new BinaryDeltaHistoryRing(16);
    const before = captureSoaNodeStates(src, [5]);
    src.x[5] = 999;
    const step = ring.commitDelta(src, before, "move-5")!;

    const emptyTarget = new SoaSceneGraph(32, "peer-b");
    const merged = mergeRemoteBinaryDeltaConflictFree(emptyTarget, deserializeBinaryDeltaStep(serializeBinaryDeltaStep(step), 32).step!);
    expect(merged.appliedIndices).toEqual([5]);
    expect(emptyTarget.isActive(5)).toBe(true);
    expect(emptyTarget.activeCount).toBe(1);
    expect(emptyTarget.allocatedSpan).toBe(6);

    const insertedSlots: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      insertedSlots.push(emptyTarget.insertNode({ kind: "sticker", x: 10, y: 10, width: 20, height: 20 }));
    }
    expect(insertedSlots).not.toContain(5);
    expect(emptyTarget.x[5]).toBeCloseTo(999, 4);
    expect(emptyTarget.activeCount).toBe(7);

    // clear() 후 redo() 시에도 activeCount/allocatedSpan 정상 복구
    src.clear();
    expect(src.activeCount).toBe(0);
    ring.undo(src);
    expect(src.isActive(5)).toBe(true);
    expect(src.activeCount).toBe(1);
    expect(src.allocatedSpan).toBeGreaterThanOrEqual(6);
  });

  it("Repro B & C: 삽입→undo 후 슬롯 재사용 시 구 textContent가 누수되지 않으며 삭제→undo 시 메타데이터와 activeCount가 복원된다", () => {
    const graph = new SoaSceneGraph(16);
    const ring = new BinaryDeltaHistoryRing(16);

    // Repro B: insert -> commit -> undo -> 메타데이터가 지워져야 함
    const beforeInsert = captureSoaNodeStates(graph, [0]);
    const idx = graph.insertNode({
      kind: "speech-balloon",
      x: 20,
      y: 20,
      width: 200,
      height: 100,
      textContent: "비밀 초안 대사",
      balloonShape: "burst",
      fontSizePx: 22,
    });
    expect(idx).toBe(0);
    ring.commitDelta(graph, beforeInsert, "insert-balloon");
    ring.undo(graph);
    expect(graph.isActive(0)).toBe(false);
    expect(graph.activeCount).toBe(0);
    expect(graph.getMetadata(0)).toBeUndefined();

    // 슬롯 0에 텍스트 없는 패널 삽입 시 이전 textContent 상속 금지
    const reused = graph.insertNode({ kind: "panel", x: 0, y: 0, width: 100, height: 100 });
    expect(reused).toBe(0);
    expect(graph.getMetadata(0)).toBeUndefined();

    // Repro C: removeNode -> commit -> undo 시 메타데이터·activeCount 완전 복원
    const bIdx = graph.insertNode({
      kind: "speech-balloon",
      x: 50,
      y: 50,
      width: 220,
      height: 120,
      textContent: "복원되어야 할 대사",
      balloonShape: "rounded-rect",
      fontSizePx: 19,
    });
    const countBeforeRemove = graph.activeCount;
    const beforeRemove = captureSoaNodeStates(graph, [bIdx]);
    graph.removeNode(bIdx);
    ring.commitDelta(graph, beforeRemove, "remove-balloon");
    expect(graph.activeCount).toBe(countBeforeRemove - 1);

    ring.undo(graph);
    expect(graph.isActive(bIdx)).toBe(true);
    expect(graph.activeCount).toBe(countBeforeRemove);
    expect(graph.getMetadata(bIdx)?.textContent).toBe("복원되어야 할 대사");
    expect(graph.getMetadata(bIdx)?.balloonShape).toBe("rounded-rect");
    expect(graph.getMetadata(bIdx)?.fontSizePx).toBe(19);
  });
});

describe("P1-1 & P1-2: CRDT 수렴 병합 · 원격 패킷 불변식 차단 · 12-float 델타 · 로컬 SELECTED 보존", () => {
  it("두 피어가 동시 편집·리컬러 후 어떤 순서로 델타를 교환해도 동일 상태로 수렴하며 슬롯 재사용 리비전은 단조 증가한다", () => {
    const peerA = new SoaSceneGraph(16, "peer-a");
    const peerB = new SoaSceneGraph(16, "peer-b");
    peerA.insertNode({ kind: "panel", x: 10, y: 10, width: 100, height: 100, selected: true });
    peerB.insertNode({ kind: "panel", x: 10, y: 10, width: 100, height: 100, selected: false });

    // Peer A에서 3회 무드 리컬러 + 편집(높은 노드 리비전)
    applyMoodPaletteRecolor(peerA, "sunset");
    applyMoodPaletteRecolor(peerA, "midnight");
    applyMoodPaletteRecolor(peerA, "daylight");
    const ringA = new BinaryDeltaHistoryRing(8);
    const capA = captureSoaNodeStates(peerA, [0]);
    peerA.x[0] = 333;
    const stepA = ringA.commitDelta(peerA, capA, "edit-a")!;

    // Peer B에서 동시 편집(같은 리비전 또는 낮은 리비전 시나리오 모두 수렴 검증)
    const ringB = new BinaryDeltaHistoryRing(8);
    const capB = captureSoaNodeStates(peerB, [0]);
    peerB.x[0] = 444;
    const stepB = ringB.commitDelta(peerB, capB, "edit-b")!;

    const pktA = deserializeBinaryDeltaStep(serializeBinaryDeltaStep(stepA), 16).step!;
    const pktB = deserializeBinaryDeltaStep(serializeBinaryDeltaStep(stepB), 16).step!;

    const resOnA = mergeRemoteBinaryDeltaConflictFree(peerA, pktB);
    const resOnB = mergeRemoteBinaryDeltaConflictFree(peerB, pktA);

    // 두 피어가 동일한 x=333(더 높은 노드 리비전)으로 수렴하고, applied/conflicted는 상호 배타
    expect(peerA.x[0]).toBeCloseTo(333, 4);
    expect(peerB.x[0]).toBeCloseTo(333, 4);
    expect(resOnA.conflictedIndices).toEqual([0]);
    expect(resOnA.appliedIndices).toEqual([]);
    expect(resOnB.appliedIndices).toEqual([0]);
    expect(resOnB.conflictedIndices).toEqual([]);

    // 로컬 SELECTED 보존 검증: peerB는 원래 selected=false였으므로 원격 selected=true로 덮이지 않음
    expect(((peerB.flags[0] ?? 0) & NODE_FLAG_SELECTED) !== 0).toBe(false);

    // 동일 리비전 타이브레이크(peerId 사전순) 수렴 검증
    const tieA = new SoaSceneGraph(8, "peer-alpha");
    const tieB = new SoaSceneGraph(8, "peer-zeta");
    tieA.insertNode({ kind: "panel", x: 1, y: 1, width: 50, height: 50 });
    tieB.insertNode({ kind: "panel", x: 1, y: 1, width: 50, height: 50 });
    const rA = new BinaryDeltaHistoryRing(4);
    const rB = new BinaryDeltaHistoryRing(4);
    const cA = captureSoaNodeStates(tieA, [0]);
    tieA.x[0] = 111;
    const sA = rA.commitDelta(tieA, cA, "a")!;
    const cB = captureSoaNodeStates(tieB, [0]);
    tieB.x[0] = 222;
    const sB = rB.commitDelta(tieB, cB, "b")!;
    mergeRemoteBinaryDeltaConflictFree(tieA, deserializeBinaryDeltaStep(serializeBinaryDeltaStep(sB), 8).step!);
    mergeRemoteBinaryDeltaConflictFree(tieB, deserializeBinaryDeltaStep(serializeBinaryDeltaStep(sA), 8).step!);
    expect(tieA.x[0]).toBeCloseTo(222, 4);
    expect(tieB.x[0]).toBeCloseTo(222, 4);

    // 슬롯 재사용 시 리비전 단조 증가 검증
    const prevRev = tieA.revision[0] ?? 0;
    tieA.removeNode(0);
    tieA.insertNode({ kind: "panel", x: 5, y: 5, width: 50, height: 50 });
    expect(tieA.revision[0]).toBeGreaterThan(prevRev);
  });

  it("P1-2 & P2: 악성 원격 패킷(kind>=7, flags>0x7F, 자기/순환 parent, 극단 좌표)을 차단하고 12-float(cornerRadius/strokeWidth)를 동기화한다", () => {
    expect(deserializeBinaryDeltaStep(buildCraftedV2Packet({ idx: 0, rev: 5, flags: NODE_FLAG_ACTIVE, kind: 999, parent: NO_PARENT_INDEX }), 16))
      .toEqual({ ok: false, errorCode: "invalid-kind" });
    expect(deserializeBinaryDeltaStep(buildCraftedV2Packet({ idx: 0, rev: 5, flags: 0xffff_ffff, kind: 0, parent: NO_PARENT_INDEX }), 16))
      .toEqual({ ok: false, errorCode: "invalid-flags" });
    expect(deserializeBinaryDeltaStep(buildCraftedV2Packet({ idx: 0, rev: 5, flags: NODE_FLAG_ACTIVE, kind: 0, parent: 0 }), 16))
      .toEqual({ ok: false, errorCode: "invalid-parent" });

    // 극단 폭(3e38)은 100,000으로 클램핑되고, insertNode 극단 좌표(1e39)도 MAX_WORLD_COORD로 클램핑
    const hugeW = deserializeBinaryDeltaStep(buildCraftedV2Packet({ idx: 0, rev: 5, w: 3e38, h: 50, flags: NODE_FLAG_ACTIVE, kind: 0, parent: NO_PARENT_INDEX }), 16);
    expect(hugeW.ok).toBe(true);
    expect(hugeW.step?.afterFloats[2]).toBe(MAX_NODE_DIMENSION);

    const g = new SoaSceneGraph(16);
    const n0 = g.insertNode({ kind: "panel", x: 1e39, y: -1e39, width: 100, height: 100 });
    expect(g.x[n0]).toBe(MAX_WORLD_COORD);
    expect(g.y[n0]).toBe(-MAX_WORLD_COORD);
    const n1 = g.insertNode({ kind: "panel", x: 0, y: 0, width: 100, height: 100, parentIndex: n0 });

    // 순환 부모(n0의 부모를 자식 n1으로 지정)를 병합 시 rejectedIndices로 차단
    const cyclicStep: BinaryDeltaStep = {
      stepSeq: 10,
      peerId: "peer-z",
      label: "cyclic",
      timestampMs: 0,
      indices: new Uint32Array([n0]),
      beforeFloats: new Float32Array(DELTA_FLOAT_PAYLOAD_SIZE),
      afterFloats: new Float32Array([0, 0, 100, 100, 0, 1, 0, 0.9, 0, 0, 8, 2]),
      beforeMeta: new Uint32Array(3),
      afterMeta: new Uint32Array([NODE_FLAG_ACTIVE | NODE_FLAG_VISIBLE, 0, n1]),
      beforeRevisions: new Uint32Array([0]),
      afterRevisions: new Uint32Array([99]),
      beforeMetadata: [null],
      afterMetadata: [null],
    };
    expect(mergeRemoteBinaryDeltaConflictFree(g, cyclicStep).rejectedIndices).toEqual([n0]);

    // 12-float 페이로드(cornerRadius, strokeWidth) 변경 감지·undo/redo·직렬화 검증
    const ring = new BinaryDeltaHistoryRing(8);
    const cap = captureSoaNodeStates(g, [n0]);
    g.cornerRadius[n0] = 42;
    g.strokeWidth[n0] = 7.5;
    const step12 = ring.commitDelta(g, cap, "style-edit")!;
    expect(step12).not.toBeNull();
    const roundTrip = deserializeBinaryDeltaStep(serializeBinaryDeltaStep(step12), 16);
    expect(roundTrip.ok).toBe(true);
    expect(roundTrip.step?.afterFloats[10]).toBeCloseTo(42, 4);
    expect(roundTrip.step?.afterFloats[11]).toBeCloseTo(7.5, 4);
    ring.undo(g);
    expect(g.cornerRadius[n0]).toBeCloseTo(8, 4);
    expect(g.strokeWidth[n0]).toBeCloseTo(2, 4);
  });
});

describe("P1-4 & 식자 P2: 타원 후속 넓은 줄 keep-all 유지 · 글자 끝선 현폭 · …/~ 공백 보존 · 전각 금칙 · 정직한 넘침", () => {
  it("감사 재현 케이스(300×200 타원, 20px, 별빛아틀리에의)에서 어절을 쪼개지 않고 넓은 중앙 줄에 수납한다", () => {
    const res = wrapKoreanTextInBalloonShape("별빛아틀리에의 마지막 조율사", {
      shape: "ellipse",
      width: 300,
      height: 200,
      fontSizePx: 20,
    });
    expect(res.lines.some((line) => line.text.includes("별빛아틀리에의"))).toBe(true);
    expect(res.overflowed).toBe(false);
  });

  it("…/~ 선행 공백을 보존하고 전각 문장부호(！？。、，}) 금칙·0.98em 폭 및 강제 분할 폭 초과 넘침을 정직하게 보고한다", () => {
    const ellipsisRes = wrapKoreanTextInBalloonShape("정말 …뭐? 진짜 ~그래!", {
      shape: "rounded-rect",
      width: 280,
      height: 160,
      fontSizePx: 16,
    });
    const joined = ellipsisRes.lines.map((l) => l.text).join(" ");
    expect(joined).toContain("정말 …뭐?");
    expect(joined).toContain("진짜 ~그래!");

    // 전각 문장부호 금칙 포함 및 0.98em 폭 측정 확인
    for (const ch of ["！", "？", "。", "、", "，", "}"]) {
      expect(KOREAN_LINE_START_FORBIDDEN_CHARS).toContain(ch);
    }
    expect(measureKoreanTextWidthPx("！", 20)).toBeCloseTo(20 * 0.98, 4);

    // 좁은 말풍선(innerW=24px)에서 금칙 문자('!') 때문에 cut=1 -> cut=2로 밀려 줄 폭(26.8px > 24px)을 넘기면 overflowed: true로 보고
    const tightRes = wrapKoreanTextInBalloonShape("가!", {
      shape: "rounded-rect",
      width: 32,
      height: 100,
      paddingX: 4,
      paddingY: 4,
      fontSizePx: 20,
    });
    expect(tightRes.overflowed).toBe(true);
    expect(tightRes.overflowText).toContain("가!");
  });
});

describe("P1-5 & LOD P2: 400ms 히스테리시스 · 1.15x 스파이크 · 정지 표본 초기화 · 60Hz 50ms 마감 복구", () => {
  it("드래그 중 400ms 이내 플래핑을 차단하고, 1.15x 미만 지터는 강등하지 않으며, 60Hz 정지 시 50ms 마감 내 복구·표본 초기화한다", () => {
    let state = createAdaptiveLodGovernorState(120);
    // 120Hz 지터(8.9ms < 8.33 * 1.15 = 9.58ms)는 강등하지 않음
    const jitter = evaluateAdaptiveLodGovernor(state, { frameTimeMs: 8.9, isInteracting: true, msSincePointerSettle: 0, nowMs: 10 });
    expect(jitter.lodTier).toBe("full-fidelity");

    // 11ms 스파이크로 interactive-fast 강등 (nowMs=100)
    const degraded = evaluateAdaptiveLodGovernor(jitter.nextState, { frameTimeMs: 11, isInteracting: true, msSincePointerSettle: 0, nowMs: 100 });
    expect(degraded.lodTier).toBe("interactive-fast");
    state = degraded.nextState;

    // 400ms 미만(nowMs=260)에는 16개 저비용 프레임이 쌓여도 플래핑 금지
    for (let i = 1; i <= 16; i += 1) {
      const step = evaluateAdaptiveLodGovernor(state, { frameTimeMs: 2.0, isInteracting: true, msSincePointerSettle: 0, nowMs: 100 + i * 10 });
      expect(step.lodTier).toBe("interactive-fast");
      state = step.nextState;
    }

    // 400ms 경과 후(nowMs=520)에는 full-fidelity로 안정 승격
    const upgraded = evaluateAdaptiveLodGovernor(state, { frameTimeMs: 2.0, isInteracting: true, msSincePointerSettle: 0, nowMs: 100 + LOD_UPGRADE_HYSTERESIS_MS + 20 });
    expect(upgraded.lodTier).toBe("full-fidelity");

    // 60Hz 정지 복구: trigger = 50 - 2*16.67 ≈ 16.67ms
    const s60 = createAdaptiveLodGovernorState(60);
    const fast60 = evaluateAdaptiveLodGovernor(s60, { frameTimeMs: 22, isInteracting: true, msSincePointerSettle: 0, nowMs: 100 });
    expect(fast60.lodTier).toBe("interactive-fast");
    const pendingSettle = evaluateAdaptiveLodGovernor(fast60.nextState, { frameTimeMs: 10, isInteracting: false, msSincePointerSettle: 8, nowMs: 108 });
    expect(pendingSettle.shouldScheduleSettleRender).toBe(true);
    expect(pendingSettle.nextSettleCheckDelayMs).toBeGreaterThan(0);

    const restored60 = evaluateAdaptiveLodGovernor(pendingSettle.nextState, {
      frameTimeMs: 10,
      isInteracting: false,
      msSincePointerSettle: Math.ceil(50 - 2 * BUDGET_60HZ_MS),
      nowMs: 120,
    });
    expect(restored60.lodTier).toBe("full-fidelity");
    expect(restored60.nextState.samplesMs).toHaveLength(0); // 이전 느린 표본 초기화
    // 다음 드래그 첫 프레임(정상 비용 5ms)이 이전 표본에 오염되지 않음
    const nextDrag = evaluateAdaptiveLodGovernor(restored60.nextState, { frameTimeMs: 5, isInteracting: true, msSincePointerSettle: 0, nowMs: 200 });
    expect(nextDrag.lodTier).toBe("full-fidelity");
    expect(BUDGET_120HZ_MS).toBeCloseTo(8.333, 2);
  });
});

describe("나머지 P2: 강체 스케일 · 20단계 자손 · 스마트가이드 · 멱등 매직리사이즈 · OKLCH 색역 매핑", () => {
  it("그룹 강체 변환이 단일 유효 스케일을 공유하고 20단계 깊이 자손까지 누락 없이 변환한다", () => {
    const graph = new SoaSceneGraph(64);
    const root = graph.insertNode({ kind: "group", x: 0, y: 0, width: 200, height: 200 });
    const small = graph.insertNode({ kind: "panel", x: 0, y: 75, width: 50, height: 50, parentIndex: root }); // cx=25, cy=100
    const big = graph.insertNode({ kind: "panel", x: 100, y: 50, width: 100, height: 100, parentIndex: root }); // cx=150, cy=100

    // 0.01 요청 시 small(50px)의 하한 1px 제약으로 공통 effectiveScale = 0.02 적용 -> 위치·크기 비율 일치
    const rigid = applyGroupRigidTransform(graph, root, { scaleFactor: 0.01 });
    expect(rigid.ok).toBe(true);
    expect(rigid.effectiveScale).toBeCloseTo(0.02, 5);
    expect(graph.width[small]).toBeCloseTo(1, 4);
    expect(graph.width[big]).toBeCloseTo(2, 4);
    const cxSmall = (graph.x[small] ?? 0) + (graph.width[small] ?? 0) * 0.5;
    const cxBig = (graph.x[big] ?? 0) + (graph.width[big] ?? 0) * 0.5;
    // 원래 중심 거리 125px * effectiveScale(0.02) = 2.5px 정확 보존
    expect(cxBig - cxSmall).toBeCloseTo(125 * 0.02, 4);

    // 깊이 20 중첩 체인 끝 노드까지 모두 변환
    let parent = root;
    let leaf = root;
    for (let d = 0; d < 20; d += 1) {
      leaf = graph.insertNode({ kind: "sticker", x: 10, y: 10, width: 20, height: 20, parentIndex: parent });
      parent = leaf;
    }
    const deepRes = applyGroupRigidTransform(graph, root, { translateX: 50 });
    expect(deepRes.affectedIndices).toContain(leaf);
    expect(graph.x[leaf]).toBeCloseTo(60, 4);
  });

  it("스마트 가이드 거짓 등간격 차단, 회전 이웃 AABB, 멱등 매직 리사이즈, 극단 글꼴, 그룹 재계산, OKLCH 색역 매핑을 검증한다", () => {
    // 경계 스냅(delta=0.2px)이 등간격(delta=2.5px)보다 우선 시 거짓 등간격 가이드 미발행
    const snap = solveSmartMagneticGuides(
      { x: 252.5, y: 100, width: 100, height: 80 },
      [
        { nodeIndex: 1, x: 100, y: 100, width: 100, height: 80 },
        { nodeIndex: 2, x: 400, y: 100, width: 100, height: 80 },
        { nodeIndex: 3, x: 252.3, y: 300, width: 100, height: 80 }, // left edge at 252.3 (delta -0.2)
      ],
      { width: 800, height: 800 },
    );
    expect(snap.snappedX).toBeCloseTo(252.3, 4);
    expect(snap.equalSpacingGuides).toHaveLength(0);

    // 회전된 노드(-0.14 rad SFX)의 이웃 AABB 확장 확인
    const tpl = instantiateWebtoonPromoTemplate("serial-notice", "insta-4x5", "daylight");
    const neighbors = extractSnapNeighborsFromScene(tpl.graph);
    const sfxNeighbor = neighbors.find((n) => n.kind === "sfx-decal");
    expect(sfxNeighbor).toBeDefined();
    expect(sfxNeighbor!.width).toBeGreaterThan(tpl.graph.width[sfxNeighbor!.nodeIndex] ?? 0);

    // 매직 리사이즈 동일 포맷 멱등성(insta-4x5 -> insta-4x5 2회 연속 적용 시 0px 수축)
    const r1 = applyMagicResizeToSceneGraph(tpl.graph, { width: 1080, height: 1350 }, "insta-4x5");
    const snapshotX = r1.nodes.map((n) => n.x);
    const snapshotW = r1.nodes.map((n) => n.width);
    const r2 = applyMagicResizeToSceneGraph(tpl.graph, { width: 1080, height: 1350 }, "insta-4x5");
    for (let i = 0; i < r2.nodes.length; i += 1) {
      expect(r2.nodes[i]?.x).toBeCloseTo(snapshotX[i] ?? 0, 4);
      expect(r2.nodes[i]?.width).toBeCloseTo(snapshotW[i] ?? 0, 4);
    }

    // 극단 fontSizePx=200 + 웹툰 세로(safeW=736)에서도 클리핑 0
    const hugeFontReflow = computeMagicResizeReflow(
      { width: 1080, height: 1350 },
      "webtoon-vertical",
      [{ nodeIndex: 0, kind: "speech-balloon", x: 100, y: 100, width: 500, height: 240, fontSizePx: 200 }],
    );
    expect(hugeFontReflow.diagnostics.clippedNodeCount).toBe(0);
    expect((hugeFontReflow.nodes[0]?.width ?? 9999)).toBeLessThanOrEqual(736 + 0.01);

    // applyMagicResizeToSceneGraph 후 그룹 경계 자손 기준 재계산 확인
    const grpScene = new SoaSceneGraph(16);
    const gIdx = grpScene.insertNode({ kind: "group", x: 0, y: 0, width: 100, height: 100 });
    const c1 = grpScene.insertNode({ kind: "panel", x: 100, y: 100, width: 300, height: 200, parentIndex: gIdx });
    applyMagicResizeToSceneGraph(grpScene, { width: 800, height: 2400 }, "print-b5");
    expect(grpScene.x[gIdx]).toBeCloseTo(grpScene.x[c1] ?? 0, 3);
    expect(grpScene.width[gIdx]).toBeCloseTo(grpScene.width[c1] ?? 0, 3);

    // OKLCH 고채도 색역 매핑(C=0.38, hue 145 녹색): 단순 클리핑 색상 왜곡 없이 녹색 우세·[0,1] 범위 보장
    const mappedGreen = oklchToLinearRgb(0.72, 0.38, 145);
    expect(mappedGreen.g).toBeGreaterThan(mappedGreen.r);
    expect(mappedGreen.g).toBeGreaterThan(mappedGreen.b);
    expect(mappedGreen.r).toBeGreaterThanOrEqual(0);
    expect(mappedGreen.b).toBeGreaterThanOrEqual(0);
    expect(mappedGreen.g).toBeLessThanOrEqual(1);
  });
});
