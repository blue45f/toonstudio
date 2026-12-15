// @vitest-environment jsdom
/// <reference types="node" />

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  ANCHORED_CORE_TOOL_SLOTS,
  DEFAULT_OPFS_SWARM_CHUNK_BYTES,
  DEFAULT_TURN_FALLBACK_URLS,
  EncryptedEdgeMailboxRelay,
  INSTANT_PRACTICE_SANDBOXES,
  LEVEL1_STARTER_BEATS,
  Level1StarterCutEngine,
  MAX_CONTEXT_SLOT_ACTIONS,
  MICRO_CHALLENGE_SKILL_TREE,
  StudioMasterAtlasAndP2pV2Panel,
  WORKFLOW_SEVEN_STAGE_ATLAS,
  addMemberAndAdvanceEpoch,
  assertAnchoredToolSlotsInvariant,
  createClientMailboxReceiverState,
  createMlsSframeGroupSession,
  createSkillTreeLedger,
  decodeUtf8Bytes,
  encodeSwarmAssetWithMerkleRs,
  encodeUtf8Bytes,
  extractKoreanChoseong,
  generateEphemeralTurnSharedSecret,
  generateMailboxSymmetricKeyBytes,
  isChallengeRecommendedReady,
  issueShortLivedTurnCredentials,
  openClientDeltaEnvelopeAndSignAck,
  openSframeMediaPacket,
  recommendNextAtlasStage,
  reconstructSwarmAssetFromShards,
  removeMemberAndAdvanceEpoch,
  resolveAnchoredWorkspaceSnapshot,
  resolveThreeChoiceVisualRecognition,
  scheduleSwarmChunkTransfers,
  sealClientDeltaEnvelope,
  sealSframeMediaPacket,
  searchMasterAtlas,
  summarizeSkillTreeLedger,
  updateMicroChallengeStatus,
  validateSkillTreeDag,
  verifyAnchoredInvariantAcrossMatrix,
  verifyShortLivedTurnCredential,
} from "./index";

const HERE = dirname(fileURLToPath(import.meta.url));

afterEach(() => {
  cleanup();
});

describe("1. 앵커드 어댑티비티 고정 7도구 불변식 & 7단계 마스터 아틀라스", () => {
  it("3숙련도 × 6선택대상(18개 조합) 전체에서 7개 도구 좌표 이동 0px 및 맥락 슬롯 4개 상한을 유지한다", () => {
    const matrix = verifyAnchoredInvariantAcrossMatrix();
    expect(matrix.valid).toBe(true);
    expect(matrix.checkedCombinations).toBe(18);
    expect(matrix.maxCoordinateDriftPx).toBe(0);
    expect(matrix.violations).toEqual([]);

    const proBg3d = resolveAnchoredWorkspaceSnapshot({
      proficiency: "pro",
      selectionTarget: "bg3d",
    });
    expect(proBg3d.anchoredTools.map((slot) => slot.id)).toEqual([
      "select",
      "brush",
      "eraser",
      "fill",
      "balloon",
      "panel-cut",
      "bg3d-stage",
    ]);
    expect(proBg3d.contextSlotRow.actions.length).toBeLessThanOrEqual(MAX_CONTEXT_SLOT_ACTIONS);
  });

  it("고정 앵커 좌표가 1px이라도 이동하거나 순서/액션 상한이 깨지면 불변식 검증기가 즉시 탐지한다", () => {
    const driftedSlots = ANCHORED_CORE_TOOL_SLOTS.map((slot, idx) =>
      idx === 3 ? { ...slot, dockYpx: slot.dockYpx + 1 } : slot,
    );
    const driftReport = assertAnchoredToolSlotsInvariant(driftedSlots);
    expect(driftReport.valid).toBe(false);
    expect(driftReport.maxCoordinateDriftPx).toBe(1);

    const base = resolveAnchoredWorkspaceSnapshot({
      proficiency: "pro",
      selectionTarget: "stroke",
    });
    const overflowingRow = {
      ...base.contextSlotRow,
      actions: [...base.contextSlotRow.actions, base.contextSlotRow.actions[0]!],
    };
    expect(() =>
      assertAnchoredToolSlotsInvariant(ANCHORED_CORE_TOOL_SLOTS, overflowingRow, { strict: true }),
    ).toThrow(/Anchored Adaptivity 불변식 위반/u);
  });

  it("7단계 워크플로 지도는 한글 초성·평문 검색과 다음 단계 추천을 정확히 연결한다", () => {
    expect(WORKFLOW_SEVEN_STAGE_ATLAS).toHaveLength(7);
    expect(extractKoreanChoseong("말풍선 자동 여백")).toBe("ㅁㅍㅅㅈㄷㅇㅂ");

    const balloonHits = searchMasterAtlas("ㅁㅍㅅ");
    expect(balloonHits.length).toBeGreaterThanOrEqual(1);
    expect(balloonHits[0]?.matchType).toBe("choseong");
    expect(balloonHits[0]?.stage.id).toBe("stage-5-lettering");

    const inkingHits = searchMasterAtlas("ㅅㅎ");
    expect(inkingHits.some((hit) => hit.stage.id === "stage-3-inking")).toBe(true);

    const deliveryHits = searchMasterAtlas("납품");
    expect(deliveryHits.some((hit) => hit.stage.id === "stage-7-delivery")).toBe(true);

    const rec = recommendNextAtlasStage(["stage-1-concept"], "bg3d");
    expect(rec.stage.id).toBe("stage-2-bg3d");
    expect(rec.suggestedSandboxId).toBe("sb-bg3d-camera");
  });
});

describe("2. 60초 레벨-1 스타터 컷 · 30초 샌드박스 · 3지선다 · 2분 스킬트리", () => {
  it("강제 팝업 0건으로 기승전결 4단계 손동작을 실측 시계 60초 안에 결정론적으로 완료 판정한다", () => {
    expect(LEVEL1_STARTER_BEATS).toHaveLength(4);
    let clockMs = 1_000;
    const engine = new Level1StarterCutEngine({ nowMs: () => clockMs });
    expect(engine.evaluate().forcedPopupCount).toBe(0);

    expect(
      engine.applyGesture({ kind: "draw-stroke", strokePointCount: 1, pathLengthPx: 10 }).accepted,
    ).toBe(false);
    expect(engine.applyGesture({ kind: "insert-dialogue", text: "어" }).accepted).toBe(false);
    expect(engine.applyGesture({ kind: "save-vertical-preview" }).accepted).toBe(false);

    clockMs += 12_000;
    expect(
      engine.applyGesture({ kind: "draw-stroke", strokePointCount: 12, pathLengthPx: 120 }).accepted,
    ).toBe(true);
    clockMs += 11_000;
    expect(
      engine.applyGesture({ kind: "insert-dialogue", text: "비가 그치면 바로 출발하자." }).accepted,
    ).toBe(true);
    clockMs += 11_000;
    expect(
      engine.applyGesture({ kind: "select-bg3d-angle", angleId: "low-angle-drama" }).accepted,
    ).toBe(true);
    clockMs += 10_000;
    const finalRes = engine.applyGesture({ kind: "save-vertical-preview", cutLabel: "ep01-cut1" });

    expect(finalRes.accepted).toBe(true);
    expect(finalRes.evaluation.isCutComplete).toBe(true);
    expect(finalRes.evaluation.completedWithin60s).toBe(true);
    expect(finalRes.evaluation.forcedPopupCount).toBe(0);
    expect(finalRes.evaluation.remainingBudgetSeconds).toBe(16);
  });

  it("3지선다 라이브 프리뷰, 30초 샌드박스 7종, 8종 2분 마이크로 챌린지 DAG 원장이 정상 동작한다", () => {
    const crisp = resolveThreeChoiceVisualRecognition("scene-lighting", "crisp");
    const soft = resolveThreeChoiceVisualRecognition("scene-lighting", "soft");
    const dramatic = resolveThreeChoiceVisualRecognition("scene-lighting", "dramatic");
    expect(crisp.selected.labelKo).toBe("선명하게");
    expect(soft.selected.labelKo).toBe("부드럽게");
    expect(dramatic.selected.labelKo).toBe("극적으로");
    expect(dramatic.selected.internalParams.shadowDepth).toBeGreaterThan(
      soft.selected.internalParams.shadowDepth,
    );

    expect(INSTANT_PRACTICE_SANDBOXES).toHaveLength(7);
    expect(INSTANT_PRACTICE_SANDBOXES.every((sb) => sb.durationSeconds === 30)).toBe(true);

    expect(MICRO_CHALLENGE_SKILL_TREE).toHaveLength(8);
    expect(validateSkillTreeDag().valid).toBe(true);

    let ledger = createSkillTreeLedger();
    const bg3dNode = MICRO_CHALLENGE_SKILL_TREE.find((n) => n.id === "mc-bg3d-horizon-match")!;
    expect(isChallengeRecommendedReady(ledger, bg3dNode)).toBe(false);

    ledger = updateMicroChallengeStatus(ledger, "mc-guided-panel-rhythm", "skip");
    expect(isChallengeRecommendedReady(ledger, bg3dNode)).toBe(true);

    ledger = updateMicroChallengeStatus(ledger, "mc-clean-contour", "start");
    ledger = updateMicroChallengeStatus(ledger, "mc-clean-contour", "pause", 40);
    expect(ledger["mc-clean-contour"]?.status).toBe("paused");
    ledger = updateMicroChallengeStatus(ledger, "mc-clean-contour", "complete", 98);
    const summary = summarizeSkillTreeLedger(ledger);
    expect(summary.completedCount).toBe(1);
    expect(summary.skippedCount).toBe(1);
  });
});

describe("3. P2P 엔진 v2 — Merkle-DAG GF(2^8) Reed-Solomon 스웜 CDN & 배압 스케줄러", () => {
  it("다중 샤드 유실과 1비트 변조 샤드 주입 상황에서도 변조 샤드를 격리하고 100% 바이트 단위 복구한다", async () => {
    const original = new Uint8Array(1337);
    for (let i = 0; i < original.byteLength; i += 1) {
      original[i] = (i * 53 + 17) & 0xff;
    }

    const bundle = await encodeSwarmAssetWithMerkleRs({
      assetId: "chapter-02-layer-pack",
      assetBytes: original,
      chunkBytes: 256,
      parityShards: 3,
    });
    expect(bundle.manifest.dataShardCount).toBe(6);
    expect(bundle.manifest.parityShardCount).toBe(3);
    expect(bundle.shards).toHaveLength(9);

    const incoming = bundle.shards
      .filter((shard) => shard.shardIndex !== 0 && shard.shardIndex !== 4)
      .map((shard) => {
        if (shard.shardIndex === 2) {
          const tampered = new Uint8Array(shard.payload);
          tampered[19] = (tampered[19] ?? 0) ^ 0x80;
          return { ...shard, payload: tampered };
        }
        return shard;
      });

    const recovered = await reconstructSwarmAssetFromShards(bundle.manifest, incoming);
    expect(recovered.ok).toBe(true);
    expect(recovered.recoveredFromErasure).toBe(true);
    expect(recovered.quarantinedShardIndices).toEqual([2]);
    expect(recovered.assetBytes).toEqual(original);

    const tooFew = await reconstructSwarmAssetFromShards(bundle.manifest, incoming.slice(0, 5));
    expect(tooFew.ok).toBe(false);
    expect(tooFew.assetBytes).toBeNull();
  });

  it("WebRTC DataChannel bufferedAmount 배압으로 혼잡 피어를 중지하고 희소 샤드를 우선 배정한다", () => {
    const plan = scheduleSwarmChunkTransfers({
      missingShardIndices: [0, 1, 2, 3],
      chunkBytes: DEFAULT_OPFS_SWARM_CHUNK_BYTES,
      peers: [
        {
          peerId: "peer-congested",
          channelState: "open",
          rttMs: 12,
          bufferedAmountBytes: 262_144,
          bufferedAmountLowThresholdBytes: 131_072,
          highWaterMarkBytes: 262_144,
          activeInFlightCount: 2,
          maxConcurrentChunks: 4,
          availableShardIndices: [0, 1, 2, 3],
        },
        {
          peerId: "peer-fast",
          channelState: "open",
          rttMs: 22,
          bufferedAmountBytes: 0,
          bufferedAmountLowThresholdBytes: 131_072,
          highWaterMarkBytes: 262_144,
          activeInFlightCount: 0,
          maxConcurrentChunks: 3,
          availableShardIndices: [0, 1, 2],
        },
        {
          peerId: "peer-rare-holder",
          channelState: "open",
          rttMs: 35,
          bufferedAmountBytes: 0,
          bufferedAmountLowThresholdBytes: 131_072,
          highWaterMarkBytes: 262_144,
          activeInFlightCount: 0,
          maxConcurrentChunks: 2,
          availableShardIndices: [0, 1, 2, 3],
        },
      ],
    });

    expect(plan.backpressurePausedPeerIds).toEqual(["peer-congested"]);
    expect(plan.assignments[0]?.shardIndex).toBe(3);
    expect(plan.assignments[0]?.peerId).toBe("peer-rare-holder");
    expect(plan.assignments.every((a) => a.peerId !== "peer-congested")).toBe(true);
    expect(plan.unassignableShardIndices).toEqual([]);
  });
});

describe("4. P2P 엔진 v2 — MLS/SFrame Epoch 회전 · 단기 HMAC-TURN · 영지식 암호화 메일박스", () => {
  it("MLS 외주 회수(Post-Compromise Security) 및 신규 합류 격리(Forward Secrecy)를 암호학적으로 증명한다", async () => {
    const ep1 = await createMlsSframeGroupSession({
      roomId: "room-ep10-secret",
      initialMembers: [
        { memberId: "owner", displayNameKo: "작가", role: "owner" },
        { memberId: "assist", displayNameKo: "어시스턴트", role: "assistant" },
        { memberId: "freelancer", displayNameKo: "외주 채색", role: "freelancer" },
      ],
    });

    const ep1Packet = await sealSframeMediaPacket({
      publicGroup: ep1.publicGroup,
      localState: ep1.memberStates.get("owner")!,
      plaintext: encodeUtf8Bytes("Epoch-1 초안 레이어"),
    });
    const assistEp1 = await openSframeMediaPacket({
      publicGroup: ep1.publicGroup,
      localState: ep1.memberStates.get("assist")!,
      packet: ep1Packet,
    });
    expect(assistEp1.ok).toBe(true);
    expect(decodeUtf8Bytes(assistEp1.plaintext!)).toBe("Epoch-1 초안 레이어");

    const tamperedHeader = await openSframeMediaPacket({
      publicGroup: ep1.publicGroup,
      localState: ep1.memberStates.get("assist")!,
      packet: { ...ep1Packet, frameCounter: 99 },
    });
    expect(tamperedHeader.ok).toBe(false);

    const ep2 = await addMemberAndAdvanceEpoch(ep1, {
      memberId: "new-reviewer",
      displayNameKo: "신규 편집자",
      role: "reviewer",
    });
    expect(ep2.publicGroup.epoch).toBe(2);
    const newJoinerOldEp = await openSframeMediaPacket({
      publicGroup: ep2.publicGroup,
      localState: ep2.memberStates.get("new-reviewer")!,
      packet: ep1Packet,
    });
    expect(newJoinerOldEp.ok).toBe(false);

    // 추방 직전 외주의 로컬 상태 참조 저장 -> 추방 후 구 키 영구 폐기 확인
    const evictedLocalRef = ep2.memberStates.get("freelancer")!;
    const ep3 = await removeMemberAndAdvanceEpoch(ep2, "freelancer");
    expect(ep3.publicGroup.epoch).toBe(3);
    expect(ep3.publicGroup.minAcceptedEpoch).toBe(3);
    expect(ep3.memberStates.has("freelancer")).toBe(false);

    const ep3Packet = await sealSframeMediaPacket({
      publicGroup: ep3.publicGroup,
      localState: ep3.memberStates.get("owner")!,
      plaintext: encodeUtf8Bytes("Epoch-3 최종 미공개 원고"),
    });

    const remainingOpen = await openSframeMediaPacket({
      publicGroup: ep3.publicGroup,
      localState: ep3.memberStates.get("assist")!,
      packet: ep3Packet,
    });
    expect(remainingOpen.ok).toBe(true);
    expect(decodeUtf8Bytes(remainingOpen.plaintext!)).toBe("Epoch-3 최종 미공개 원고");

    const revokedOpen = await openSframeMediaPacket({
      publicGroup: ep3.publicGroup,
      localState: evictedLocalRef,
      packet: ep3Packet,
    });
    expect(revokedOpen.ok).toBe(false);
  });

  it("단기 HMAC-TURN(TCP/443 폴백)은 <=600초 TTL·서명·만료·비암호화 URL을 fail-closed 검증한다", async () => {
    const secret = generateEphemeralTurnSharedSecret();
    const nowSec = 1_790_000_000;

    const grant = await issueShortLivedTurnCredentials({
      userId: "artist-01",
      ttlSeconds: 300,
      nowEpochSeconds: nowSec,
      sharedSecretBytes: secret,
      fallbackUrls: DEFAULT_TURN_FALLBACK_URLS,
    });
    const secretHex = Array.from(secret, (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(JSON.stringify(grant)).not.toContain(secretHex);

    expect(
      (await verifyShortLivedTurnCredential({ grant, sharedSecretBytes: secret, nowEpochSeconds: nowSec + 120 })).valid,
    ).toBe(true);
    expect(
      (await verifyShortLivedTurnCredential({ grant, sharedSecretBytes: secret, nowEpochSeconds: nowSec + 301 })).valid,
    ).toBe(false);
    expect(
      (await verifyShortLivedTurnCredential({ grant: { ...grant, credential: "AAAA" }, sharedSecretBytes: secret, nowEpochSeconds: nowSec + 10 })).valid,
    ).toBe(false);

    await expect(
      issueShortLivedTurnCredentials({ userId: "artist-01", ttlSeconds: 601, nowEpochSeconds: nowSec, sharedSecretBytes: secret }),
    ).rejects.toThrow(/600초/u);
    await expect(
      issueShortLivedTurnCredentials({ userId: "artist-01", ttlSeconds: Number.NaN, nowEpochSeconds: nowSec, sharedSecretBytes: secret }),
    ).rejects.toThrow();
    await expect(
      issueShortLivedTurnCredentials({
        userId: "artist-01",
        ttlSeconds: 120,
        nowEpochSeconds: nowSec,
        sharedSecretBytes: secret,
        fallbackUrls: ["turn:insecure.example:3478?transport=udp"],
      }),
    ).rejects.toThrow(/RFC 7065/u);
  });

  it("영지식 암호화 엣지 메일박스는 릴레이에 평문을 0바이트 노출하며 서명 ACK 검증 즉시 영구 파기한다", async () => {
    const relay = new EncryptedEdgeMailboxRelay();
    const receiverState = createClientMailboxReceiverState();
    const sharedKey = generateMailboxSymmetricKeyBytes();
    const secretDeltaText = "CONFIDENTIAL-WEBTOON-EP12-FINAL-ENDING-DELTA";
    const nowMs = 1_790_000_000_000;

    const envelope = await sealClientDeltaEnvelope({
      roomId: "room-handoff",
      senderId: "peer-a",
      recipientId: "peer-b",
      epoch: 1,
      senderSeq: 0,
      plaintextDelta: encodeUtf8Bytes(secretDeltaText),
      sharedKeyBytes: sharedKey,
      ttlSeconds: 900,
      nowMs,
    });
    expect(relay.putSealedEnvelope(envelope, nowMs).accepted).toBe(true);

    const snapshotJson = JSON.stringify(relay.inspectRelayStorageSnapshot(nowMs));
    expect(snapshotJson).not.toContain(secretDeltaText);
    expect(snapshotJson).not.toContain("ENDING-DELTA");

    const forgedAck = await relay.acknowledgeAndPurge({
      envelopeId: envelope.envelopeId,
      recipientId: "peer-b",
      ackSignatureHex: "00".repeat(32),
      nowMs: nowMs + 1000,
    });
    expect(forgedAck.purged).toBe(false);
    expect(relay.getSealedEnvelope(envelope.envelopeId, nowMs + 1000)).not.toBeNull();

    const checkout = relay.checkoutSealedEnvelope(envelope.envelopeId, "peer-b", nowMs + 2000);
    expect(checkout.envelope).not.toBeNull();
    const opened = await openClientDeltaEnvelopeAndSignAck({
      envelope: checkout.envelope!,
      expectedRecipientId: "peer-b",
      sharedKeyBytes: sharedKey,
      receiverState,
      nowMs: nowMs + 2000,
    });
    expect(opened.ok).toBe(true);
    expect(decodeUtf8Bytes(opened.plaintextDelta!)).toBe(secretDeltaText);

    const purged = await relay.acknowledgeAndPurge({
      envelopeId: envelope.envelopeId,
      recipientId: "peer-b",
      ackSignatureHex: opened.ackSignatureHex!,
      nowMs: nowMs + 2500,
    });
    expect(purged.purged).toBe(true);
    expect(relay.inspectRelayStorageSnapshot(nowMs + 2500)).toHaveLength(0);
    expect(relay.getSealedEnvelope(envelope.envelopeId, nowMs + 2500)).toBeNull();
  });
});

describe("5. Calm Atelier 통합 UI · WAI-ARIA 접근성 · Reduced Motion · 정적 위생 게이트", () => {
  it("4개 탭의 로빙 tabIndex, 키보드 화살표/Home/End 포커스, hidden 마운트 및 라이브 모션 설정을 준수한다", async () => {
    let reducedFlag = false;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({
        get matches() {
          return reducedFlag;
        },
        media: "(prefers-reduced-motion: reduce)",
        addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
          listeners.add(cb);
        },
        removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => {
          listeners.delete(cb);
        },
      }),
    });

    try {
      render(<StudioMasterAtlasAndP2pV2Panel />);

      const tabs = screen.getAllByRole("tab");
      expect(tabs).toHaveLength(4);
      expect(tabs[0]?.getAttribute("tabindex")).toBe("0");
      expect(tabs[1]?.getAttribute("tabindex")).toBe("-1");

      const panels = screen.getAllByRole("tabpanel", { hidden: true });
      expect(panels).toHaveLength(4);
      expect(panels[0]?.hidden).toBe(false);
      expect(panels[1]?.hidden).toBe(true);

      tabs[0]?.focus();
      fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
      expect(document.activeElement).toBe(tabs[1]);
      expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
      expect(panels[1]?.hidden).toBe(false);

      fireEvent.keyDown(tabs[1]!, { key: "End" });
      expect(document.activeElement).toBe(tabs[3]);
      expect(panels[3]?.hidden).toBe(false);

      fireEvent.keyDown(tabs[3]!, { key: "Home" });
      expect(document.activeElement).toBe(tabs[0]);
      expect(panels[0]?.hidden).toBe(false);

      fireEvent.click(screen.getByRole("button", { name: /첫 선 긋기 실행/u }));
      fireEvent.click(screen.getByRole("button", { name: /말풍선 올리기/u }));
      const eyeLevelBtn = screen.getByRole("button", { name: /눈높이 골목 시점/u });
      expect(eyeLevelBtn.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(eyeLevelBtn);
      expect(eyeLevelBtn.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: /세로 컷 미리보기 저장/u }));
      expect(screen.getByText(/진행 4\/4 \(100%\)/u)).toBeTruthy();

      fireEvent.click(tabs[1]!);
      const searchInput = screen.getByLabelText("기능 지도 초성 또는 평문 검색");
      fireEvent.change(searchInput, { target: { value: "ㅁㅍㅅ" } });
      expect(screen.getByText("말풍선 자동 여백·꼬리")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /극적으로/u }));
      expect(screen.getByText(/선화 느낌 고르기 → "극적으로" 적용/u)).toBeTruthy();

      fireEvent.click(tabs[2]!);
      fireEvent.click(screen.getByRole("button", { name: /유실·변조 복구 검증 실행/u }));
      await waitFor(() => {
        expect(screen.getByText(/무손실 일치 \(SHA-256 통과\)/u)).toBeTruthy();
      });

      fireEvent.click(tabs[3]!);
      fireEvent.click(screen.getByRole("button", { name: /외주 제외 · Epoch 회전 검증/u }));
      await waitFor(() => {
        expect(screen.getByText(/PCS 검증 완료/u)).toBeTruthy();
      });

      const rootSection = screen.getByLabelText("ToonStudio 마스터 아틀라스 및 P2P v2 워크스페이스");
      expect(rootSection.getAttribute("data-reduced-motion")).toBe("false");
      act(() => {
        reducedFlag = true;
        for (const cb of listeners) {
          cb({ matches: true } as MediaQueryListEvent);
        }
      });
      expect(rootSection.getAttribute("data-reduced-motion")).toBe("true");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("정적 위생 규칙(줄 수 상한 · Sparkles/transition-all/bg-clip-text/raw색/스토리지/과장문구 0건)을 만족한다", () => {
    const allFiles = readdirSync(HERE).filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"));
    const prodFiles = allFiles.filter((name) => !name.endsWith(".test.tsx") && !name.endsWith(".test.ts"));
    const testFiles = allFiles.filter((name) => name.endsWith(".test.tsx") || name.endsWith(".test.ts"));
    expect(prodFiles.length).toBeGreaterThanOrEqual(7);

    for (const file of prodFiles) {
      const source = readFileSync(join(HERE, file), "utf-8");
      const lineCount = source.split("\n").length;
      expect(lineCount, `${file} 줄 수 초과`).toBeLessThanOrEqual(680);
      expect(source).not.toMatch(/\bSparkles\b/u);
      expect(source).not.toContain("✨");
      expect(source).not.toContain("transition-all");
      expect(source).not.toContain("bg-clip-text");
      expect(source).not.toMatch(/\b(localStorage|sessionStorage)\b/u);
      expect(source).not.toContain("서버 비용 0원");
      if (file.endsWith(".tsx")) {
        expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
        expect(source).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/u);
        expect(source).not.toContain("forced-colors:outline ");
      }
    }

    for (const testFile of testFiles) {
      const testSource = readFileSync(join(HERE, testFile), "utf-8");
      expect(testSource.split("\n").length, `${testFile} 줄 수 초과`).toBeLessThanOrEqual(650);
    }
  });
});
