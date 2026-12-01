/**
 * ToonMesh 제로-리크(Zero-Leak) P2P 연산 품앗이 · 카나리 검증 크레딧 원장 ·
 * Cloudflare Durable Objects(`realtime.toonstudio.cloud`) 컷-락 협업실 제어판.
 */

import { CheckCircle2, Cpu, Gift, Lock, Radio, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import { STUDIO_STAGE_LABELS_KO, computeEpisodeBurndownReport } from "../wasm64-wave164-cut-lock-lease-and-episode-burndown-orchestrator";

import {
  buildRealtimeCutLockWebSocketUrl,
  createSampleCutLockDoRoomState,
  encodeCutLockDoEnvelope,
  processCutLockRoomEnvelope,
} from "./realtime-cutlock-do-bridge";
import {
  STUDIO_CREDIT_GIFT_CATALOG,
  createStudioCreditLedgerState,
  redeemStudioComputeCredits,
  sha256ToonMeshHex,
  verifyCreditLedgerHashChain,
  verifyP2pTileSubmissionAndSettleCredits,
} from "./toonmesh-canary-and-credit-ledger";
import {
  REALTIME_CUTLOCK_HOST,
  REALTIME_CUTLOCK_PROTOCOL_VERSION,
  type CutLockDoBroadcastEnvelope,
  type CutLockDoEnvelope,
  type CutLockDoRoomState,
  type StudioCreditLedgerState,
  type ToonMeshComputeTier,
  type ToonMeshWorkloadClassification,
  type WorkerDeviceTelemetry,
} from "./toonmesh-types";
import {
  classifyAndGuardWorkloadForToonMesh,
  computeReferenceTileOutputDigestHex,
  evaluateWorkerNodeEligibility,
  partitionWorkloadIntoAnonymousTiles,
} from "./toonmesh-zero-leak-router";

export interface StudioToonMeshAndCutLockPanelProps {
  readonly locale?: "ko" | "en";
  readonly className?: string;
}

type DevicePresetId = "desktop-idle" | "mobile-safe" | "mobile-battery-low" | "desktop-overheat";

const DEMO_ACCOUNT_ID = "artist-local-node";
const DEMO_BASE_NOW_MS = 1_760_000_000_000;

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${FOCUS_RING}`;
const BTN_SOLID = `${BTN_BASE} bg-accent px-3.5 py-2 text-on-accent hover:bg-accent-2`;
const BTN_OUTLINE = `${BTN_BASE} border border-line bg-card px-3 py-2 text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border border-accent bg-accent-soft px-3 py-2 text-accent`;

const CLASSIFICATION_OPTIONS: readonly { readonly id: ToonMeshWorkloadClassification; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "unpublished-manuscript", labelKo: "미공개 연재 원고", labelEn: "Unpublished Manuscript" },
  { id: "private-artist-lora", labelKo: "개인 화풍 LoRA", labelEn: "Private Artist LoRA" },
  { id: "public-cc0-asset-bake", labelKo: "공개 CC0 에셋 베이크", labelEn: "Public CC0 Asset Bake" },
  { id: "anonymized-split-tile-filter", labelKo: "익명 256px 분할 타일", labelEn: "Anonymous 256px Split Tile" },
];

const TIER_OPTIONS: readonly { readonly id: ToonMeshComputeTier; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "tier1-private-home-farm", labelKo: "Tier 1 로컬·홈팜", labelEn: "Tier 1 Local / Home Farm" },
  { id: "tier2-community-p2p-split-tile", labelKo: "Tier 2 커뮤니티 P2P", labelEn: "Tier 2 Community P2P" },
  { id: "tier3-onpod-burst-optin", labelKo: "Tier 3 OnPod 버스트", labelEn: "Tier 3 OnPod Burst" },
];

const DEVICE_PRESETS: Readonly<Record<DevicePresetId, { readonly labelKo: string; readonly labelEn: string; readonly base: Omit<WorkerDeviceTelemetry, "optInConsent"> }>> = {
  "desktop-idle": {
    labelKo: "데스크톱 유휴 · WebGPU",
    labelEn: "Desktop Idle · WebGPU",
    base: { deviceId: "dev-desktop-mac", kind: "desktop", isCharging: true, isWifi: true, batteryPercent: 100, thermalState: "nominal", isIdle: true, hasWebGpu: true },
  },
  "mobile-safe": {
    labelKo: "모바일 충전·Wi-Fi·92%",
    labelEn: "Mobile Charging · Wi-Fi · 92%",
    base: { deviceId: "dev-mobile-pad", kind: "mobile", isCharging: true, isWifi: true, batteryPercent: 92, thermalState: "nominal", isIdle: true, hasWebGpu: true },
  },
  "mobile-battery-low": {
    labelKo: "모바일 미충전·배터리 55%",
    labelEn: "Mobile Unplugged · 55%",
    base: { deviceId: "dev-mobile-unplugged", kind: "mobile", isCharging: false, isWifi: true, batteryPercent: 55, thermalState: "nominal", isIdle: true, hasWebGpu: false },
  },
  "desktop-overheat": {
    labelKo: "데스크톱 발열 위험",
    labelEn: "Desktop Critical Thermal",
    base: { deviceId: "dev-desktop-hot", kind: "desktop", isCharging: true, isWifi: true, batteryPercent: 100, thermalState: "critical", isIdle: true, hasWebGpu: true },
  },
};

const DEVICE_PRESET_ORDER: readonly DevicePresetId[] = ["desktop-idle", "mobile-safe", "mobile-battery-low", "desktop-overheat"];

function createRoomEnvelopeBase(room: CutLockDoRoomState, seq: number, sentAtMs: number, senderId: string) {
  return {
    protocol: REALTIME_CUTLOCK_PROTOCOL_VERSION,
    host: REALTIME_CUTLOCK_HOST,
    workId: room.workId,
    roomId: room.roomId,
    roomKey: room.roomKey,
    episodeId: room.leaseState.episodeId,
    senderId,
    seq,
    sentAtMs,
  };
}

/** ToonMesh P2P 연산 품앗이 · 카나리 크레딧 원장 · Durable Objects 컷-락 협업실 패널. */
export function StudioToonMeshAndCutLockPanel(props: StudioToonMeshAndCutLockPanelProps): ReactElement {
  const isEn = (props.locale ?? "ko") === "en";
  const pick = (ko: string, en: string): string => (isEn ? en : ko);
  const headingId = useId();

  const [classification, setClassification] = useState<ToonMeshWorkloadClassification>("unpublished-manuscript");
  const [requestedTier, setRequestedTier] = useState<ToonMeshComputeTier>("tier2-community-p2p-split-tile");
  const [onpodBurstOptIn, setOnpodBurstOptIn] = useState<boolean>(false);

  const [workerOptIn, setWorkerOptIn] = useState<boolean>(false);
  const [devicePreset, setDevicePreset] = useState<DevicePresetId>("desktop-idle");
  const [batchCounter, setBatchCounter] = useState<number>(1);
  const [ledger, setLedger] = useState<StudioCreditLedgerState>(() => createStudioCreditLedgerState({ [DEMO_ACCOUNT_ID]: 24 }));
  const [meshStatusMsg, setMeshStatusMsg] = useState<string>("");

  const [roomState, setRoomState] = useState<CutLockDoRoomState>(() => createSampleCutLockDoRoomState(DEMO_BASE_NOW_MS));
  const [roomNowMs, setRoomNowMs] = useState<number>(DEMO_BASE_NOW_MS);
  const [roomSeq, setRoomSeq] = useState<number>(1);
  const [roomStatusMsg, setRoomStatusMsg] = useState<string>("");
  const [lastBroadcast, setLastBroadcast] = useState<CutLockDoBroadcastEnvelope | null>(null);

  const routingDecision = useMemo(
    () =>
      classifyAndGuardWorkloadForToonMesh({
        jobId: "job-guard-preview",
        titleKo: "원고 보안 라우팅 미리보기",
        classification,
        requestedTier,
        onpodBurstOptIn,
        hasPrivateHomeFarm: false,
        episodeId: "ep-042",
        authorId: "author-01",
        cutIds: ["C01", "C02"],
        widthPx: 1024,
        heightPx: 512,
      }),
    [classification, requestedTier, onpodBurstOptIn],
  );

  const eligibility = useMemo(
    () => evaluateWorkerNodeEligibility({ ...DEVICE_PRESETS[devicePreset].base, optInConsent: workerOptIn }),
    [devicePreset, workerOptIn],
  );

  const chainCheck = useMemo(() => verifyCreditLedgerHashChain(ledger), [ledger]);
  const balance = ledger.balancesByAccount[DEMO_ACCOUNT_ID] ?? 0;
  const localPeer = ledger.peers[DEMO_ACCOUNT_ID] ?? null;

  const burndown = useMemo(
    () =>
      computeEpisodeBurndownReport({
        episodeId: roomState.leaseState.episodeId,
        episodeTitleKo: roomState.episodeTitleKo,
        totalWindowHours: roomState.totalWindowHours,
        elapsedHours: roomState.elapsedHours,
        deadlineRemainingHours: roomState.deadlineRemainingHours,
        workdayHours: roomState.workdayHours,
        assistants: roomState.assistants,
        workItems: roomState.workItems,
        leaseState: roomState.leaseState,
        nowMs: roomNowMs,
      }),
    [roomState, roomNowMs],
  );

  const activeLeaseList = useMemo(
    () => Object.keys(roomState.leaseState.activeLeases).sort().map((k) => roomState.leaseState.activeLeases[k]),
    [roomState],
  );

  function handleRunP2pBatch(simulateCheater: boolean): void {
    const nextBatch = batchCounter + 1;
    setBatchCounter(nextBatch);
    const targetPeerId = simulateCheater ? "peer-byzantine-sim" : DEMO_ACCOUNT_ID;
    const localVerifierSecret = sha256ToonMeshHex(`local-verifier-demo|${nextBatch}|${DEMO_BASE_NOW_MS}`);
    const partition = partitionWorkloadIntoAnonymousTiles(
      {
        jobId: `mesh-job-${nextBatch}`,
        titleKo: "공개 CC0 스토어 텍스처 베이크",
        classification: "public-cc0-asset-bake",
        requestedTier: "tier2-community-p2p-split-tile",
        episodeId: "public-catalog",
        authorId: "cc0-studio",
        widthPx: 768,
        heightPx: 512,
        tileSizePx: 256,
        assignedPeerId: targetPeerId,
      },
      { verifierSecret: localVerifierSecret, assignedPeerId: targetPeerId },
    );
    const canaryTargetNonce = partition.privateCanaryAnswers[0]?.packetNonce ?? "";
    const results = partition.publicPackets.map((pkt) => ({
      packetNonce: pkt.packetNonce,
      outputSha256Hex:
        simulateCheater && pkt.packetNonce === canaryTargetNonce
          ? "0".repeat(64)
          : computeReferenceTileOutputDigestHex(pkt, localVerifierSecret),
      computeMs: 14,
    }));
    const spotCheckSet = new Set(partition.spotCheckPacketNonces);
    const trustedPeerConsensusResults = partition.publicPackets
      .filter((pkt) => spotCheckSet.has(pkt.packetNonce))
      .map((pkt) => ({
        peerId: "peer-verifier-quorum",
        packetNonce: pkt.packetNonce,
        outputSha256Hex: computeReferenceTileOutputDigestHex(pkt, localVerifierSecret),
      }));

    const settled = verifyP2pTileSubmissionAndSettleCredits(
      ledger,
      partition,
      {
        submissionId: `sub-${nextBatch}`,
        batchId: partition.batchId,
        peerId: targetPeerId,
        submittedAtMs: DEMO_BASE_NOW_MS + nextBatch * 1_000,
        results,
      },
      { trustedPeerConsensusResults, assignedPeerId: targetPeerId },
    );
    setLedger(settled.state);
    setMeshStatusMsg(settled.summaryKo);
  }

  function handleRedeemGift(itemIndex: number): void {
    const item = STUDIO_CREDIT_GIFT_CATALOG[itemIndex];
    if (!item) return;
    const res = redeemStudioComputeCredits(ledger, {
      accountId: DEMO_ACCOUNT_ID,
      itemId: item.itemId,
      timestampMs: DEMO_BASE_NOW_MS + ledger.nextSeq * 1_000,
    });
    setLedger(res.state);
    setMeshStatusMsg(res.summaryKo);
  }

  function dispatchRoomEnvelope(envelope: CutLockDoEnvelope, serverNowMs: number, sessionAssistantId: string): void {
    const processed = processCutLockRoomEnvelope(roomState, encodeCutLockDoEnvelope(envelope), {
      serverNowMs,
      sessionAssistantId,
    });
    setRoomState(processed.roomState);
    setRoomSeq((prev) => prev + 1);
    if (processed.broadcastEnvelope) setLastBroadcast(processed.broadcastEnvelope);
    setRoomStatusMsg(processed.reasonKo);
  }

  function handleAcquireCutC03(): void {
    const nextNow = roomNowMs + 5_000;
    setRoomNowMs(nextNow);
    dispatchRoomEnvelope(
      {
        ...createRoomEnvelopeBase(roomState, roomSeq, nextNow, "asst-seoyeon"),
        kind: "acquire-lease",
        payload: { cutId: "C03", stage: "line-art", assistantId: "asst-seoyeon", nowMs: nextNow },
      },
      nextNow,
      "asst-seoyeon",
    );
  }

  function handleTestStaleZombiePatch(): void {
    const nextNow = roomNowMs + 5_000;
    setRoomNowMs(nextNow);
    dispatchRoomEnvelope(
      {
        ...createRoomEnvelopeBase(roomState, roomSeq, nextNow, "asst-doyun"),
        kind: "merge-patches",
        payload: {
          nowMs: nextNow,
          patches: [
            {
              patchId: `zombie-patch-${roomSeq}`,
              cutId: "C02",
              stage: "line-art",
              authorId: "asst-doyun",
              fencingToken: 1,
              baseRevision: 0,
              submittedAtMs: nextNow,
              opKind: "stroke-batch",
              layerPath: "cuts/C02/line-art/zombie-overwrite.layer",
              payloadDigestHex: "deadbeef".repeat(8),
              progressDeltaHours: 1,
              summaryKo: "만료된 구토큰 좀비 덮어쓰기 시도",
            },
          ],
        },
      },
      nextNow,
      "asst-doyun",
    );
  }

  function handleReclaimExpired(): void {
    const futureMs = roomNowMs + 35 * 60 * 1000;
    setRoomNowMs(futureMs);
    dispatchRoomEnvelope(
      {
        ...createRoomEnvelopeBase(roomState, roomSeq, futureMs, "room-coordinator"),
        kind: "reclaim-expired",
        payload: { nowMs: futureMs },
      },
      futureMs,
      "room-coordinator",
    );
  }

  const realtimeUrl = buildRealtimeCutLockWebSocketUrl(roomState.workId, roomState.roomId);

  return (
    <section
      data-testid="studio-toonmesh-cutlock-panel"
      aria-labelledby={headingId}
      className={`flex flex-col gap-4 rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
        <div className="space-y-1">
          <h2 id={headingId} className="text-sm font-bold text-fg [word-break:keep-all]">
            {pick("ToonMesh 제로-리크 P2P 연산 품앗이 · Durable Objects 컷-락 협업실", "ToonMesh Zero-Leak P2P Compute & Durable Objects Cut-Lock Room")}
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            {pick(
              "미공개 원고는 로컬·개인 홈팜에 고정하고, 공개·익명 타일만 카나리 검증 P2P 품앗이와 실시간 컷-락 협업실로 연결합니다.",
              "Unpublished manuscripts stay locked to local/home-farm execution while anonymized tiles run with canary verification and Durable Objects Cut-Lock rooms.",
            )}
          </p>
        </div>
        <span data-testid="toonmesh-noncash-badge" className="inline-flex items-center gap-1.5 rounded-full border border-good bg-good-soft px-2.5 py-1 text-[11px] font-semibold text-good [word-break:keep-all]">
          <ShieldCheck size={14} aria-hidden="true" />
          {pick("현금 환전 불가 · 비암호화폐 · 원고 유출 차단", "Non-Cash · Non-Crypto · Zero-Leak")}
        </span>
      </header>

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5">
        <div className="flex items-center gap-2">
          <Lock size={15} className="text-accent" aria-hidden="true" />
          <h3 className="text-xs font-bold text-fg [word-break:keep-all]">{pick("1. 3-Tier 원고 유출 차단 방패", "1. 3-Tier Manuscript Privacy Shield")}</h3>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={pick("작업 보안 분류", "Workload classification")}>
          {CLASSIFICATION_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" data-testid={`toonmesh-class-${opt.id}`} aria-pressed={classification === opt.id} onClick={() => setClassification(opt.id)} className={classification === opt.id ? BTN_ACTIVE : BTN_OUTLINE}>
              {isEn ? opt.labelEn : opt.labelKo}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={pick("요청 연산 티어", "Requested compute tier")}>
          {TIER_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" data-testid={`toonmesh-tier-${opt.id}`} aria-pressed={requestedTier === opt.id} onClick={() => setRequestedTier(opt.id)} className={requestedTier === opt.id ? BTN_ACTIVE : BTN_OUTLINE}>
              {isEn ? opt.labelEn : opt.labelKo}
            </button>
          ))}
          <button type="button" data-testid="toonmesh-burst-optin-toggle" aria-pressed={onpodBurstOptIn} onClick={() => setOnpodBurstOptIn((prev) => !prev)} className={onpodBurstOptIn ? BTN_ACTIVE : BTN_OUTLINE}>
            {onpodBurstOptIn ? pick("Tier 3 버스트 동의: 켜짐", "Tier 3 Burst Opt-In: On") : pick("Tier 3 버스트 동의: 꺼짐(기본)", "Tier 3 Burst Opt-In: Off (Default)")}
          </button>
        </div>
        <div
          data-testid="toonmesh-routing-verdict"
          data-effective-tier={routingDecision.effectiveTier}
          data-blocked-public-p2p={String(routingDecision.wasBlockedPublicP2p)}
          className={`rounded-lg border p-3 text-xs [word-break:keep-all] ${
            routingDecision.wasReroutedForPrivacy || routingDecision.wasBlockedUnoptedBurst ? "border-warn bg-warning-soft text-fg" : "border-good bg-good-soft text-fg"
          }`}
        >
          <p className="font-semibold">
            {pick("최종 라우팅: ", "Effective Tier: ")}
            <span className="font-mono">{routingDecision.effectiveTier}</span>
            {" · "}
            <span className="font-mono">{routingDecision.executionTarget}</span>
          </p>
          <p className="mt-1 text-fg-2">{routingDecision.rationaleKo}</p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu size={15} className="text-accent" aria-hidden="true" />
              <h3 className="text-xs font-bold text-fg [word-break:keep-all]">{pick("2. 유휴 연산 품앗이 · 기기 안전 게이트", "2. Idle Compute Opt-In & Device Gate")}</h3>
            </div>
            <button type="button" data-testid="toonmesh-worker-optin-toggle" aria-pressed={workerOptIn} onClick={() => setWorkerOptIn((prev) => !prev)} className={workerOptIn ? BTN_SOLID : BTN_OUTLINE}>
              {workerOptIn ? pick("품앗이 참여 켜짐", "Opt-In Active") : pick("유휴 연산 품앗이 참여", "Enable Idle Compute")}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {DEVICE_PRESET_ORDER.map((presetId) => (
              <button key={presetId} type="button" data-testid={`toonmesh-device-${presetId}`} aria-pressed={devicePreset === presetId} onClick={() => setDevicePreset(presetId)} className={devicePreset === presetId ? BTN_ACTIVE : BTN_OUTLINE}>
                {isEn ? DEVICE_PRESETS[presetId].labelEn : DEVICE_PRESETS[presetId].labelKo}
              </button>
            ))}
          </div>
          <div data-testid="toonmesh-eligibility-status" data-eligible={String(eligibility.eligible)} className={`rounded-lg border p-2.5 text-xs [word-break:keep-all] ${eligibility.eligible ? "border-good bg-good-soft" : "border-warn bg-warning-soft"}`}>
            <p className="font-semibold">
              {eligibility.eligible ? pick("기기 안전 게이트 통과", "Safety Gate Passed") : pick("안전 게이트 대기", "Safety Gate Holding")}
              {" · "}
              <span className="font-mono tabular-nums">{`${eligibility.computeBackend} (${eligibility.maxConcurrentTiles} tiles)`}</span>
            </p>
            <p className="mt-1 text-fg-2">{eligibility.summaryKo}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="toonmesh-run-honest-batch" onClick={() => handleRunP2pBatch(false)} className={BTN_SOLID}>
              <CheckCircle2 size={14} aria-hidden="true" />
              {pick("카나리 검증 품앗이 1배치 실행", "Run Verified P2P Batch")}
            </button>
            <button type="button" data-testid="toonmesh-run-cheater-batch" onClick={() => handleRunP2pBatch(true)} className={BTN_OUTLINE}>
              <ShieldAlert size={14} aria-hidden="true" />
              {pick("변조 피어 차단 검증", "Test Cheater Slash")}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gift size={15} className="text-accent" aria-hidden="true" />
              <h3 className="text-xs font-bold text-fg [word-break:keep-all]">{pick("3. 비현금성 스튜디오 크레딧 원장", "3. Non-Redeemable Studio Credit Ledger")}</h3>
            </div>
            <span data-testid="toonmesh-credit-balance" className="rounded-lg border border-accent bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent tabular-nums">
              {`${balance} CR`}
            </span>
          </div>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            {pick(
              `해시 체인 무결성: ${chainCheck.valid ? "검증 통과" : "오류"} (${chainCheck.checkedCount}건) · 로컬 피어 평판: ${localPeer ? localPeer.reputation.toFixed(2) : "0.85"}`,
              `Hash chain: ${chainCheck.valid ? "verified" : "broken"} (${chainCheck.checkedCount}) · Peer trust: ${localPeer ? localPeer.reputation.toFixed(2) : "0.85"}`,
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {STUDIO_CREDIT_GIFT_CATALOG.slice(0, 3).map((gift, idx) => (
              <button key={gift.itemId} type="button" data-testid={`toonmesh-redeem-${gift.category}`} onClick={() => handleRedeemGift(idx)} className={BTN_OUTLINE}>
                {`${isEn ? gift.labelEn : gift.labelKo} (${gift.costCredits} CR)`}
              </button>
            ))}
          </div>
          {meshStatusMsg ? (
            <p data-testid="toonmesh-ledger-feedback" role="status" className="rounded-lg border border-line-strong bg-raised px-3 py-2 text-xs text-fg [word-break:keep-all]">
              {meshStatusMsg}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio size={15} className="text-accent" aria-hidden="true" />
            <h3 className="text-xs font-bold text-fg [word-break:keep-all]">
              {pick("4. Durable Objects 실시간 컷-락 협업실 브리지", "4. Durable Objects Real-Time Cut-Lock Room Bridge")}
            </h3>
          </div>
          <span data-testid="toonmesh-do-endpoint" className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-[11px] text-fg-2">
            {realtimeUrl}
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-canvas p-2.5 text-xs">
            <span className="text-fg-2">{pick("활성 컷-락 리스", "Active Cut-Locks")}</span>
            <p data-testid="toonmesh-active-lease-count" className="mt-0.5 font-bold text-fg tabular-nums">{activeLeaseList.length}</p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5 text-xs">
            <span className="text-fg-2">{pick("회차 완료율 · 잔여 공수", "Completion · Remaining")}</span>
            <p data-testid="toonmesh-burndown-summary" className="mt-0.5 font-bold text-fg tabular-nums">
              {`${Math.round(burndown.completionRatio * 100)}% · ${burndown.remainingEffortHours.toFixed(1)}h`}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2.5 text-xs">
            <span className="text-fg-2">{pick("공개 브로드캐스트 보호", "Broadcast Token Guard")}</span>
            <p className="mt-0.5 font-semibold text-good [word-break:keep-all]">{pick("펜싱 토큰 비노출", "Tokens Redacted")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="toonmesh-do-acquire-c03" onClick={handleAcquireCutC03} className={BTN_SOLID}>
            <Users size={14} aria-hidden="true" />
            {pick("C03 선화 컷-락 획득", "Acquire C03 Line-Art Lock")}
          </button>
          <button type="button" data-testid="toonmesh-do-stale-patch" onClick={handleTestStaleZombiePatch} className={BTN_OUTLINE}>
            <ShieldAlert size={14} aria-hidden="true" />
            {pick("구토큰 좀비 패치 차단 시험", "Test Stale Fencing Rejection")}
          </button>
          <button type="button" data-testid="toonmesh-do-reclaim-expired" onClick={handleReclaimExpired} className={BTN_OUTLINE}>
            {pick("만료 리스 회수", "Reclaim Expired Leases")}
          </button>
        </div>
        {roomStatusMsg ? (
          <p data-testid="toonmesh-do-feedback" role="status" className="rounded-lg border border-line-strong bg-raised px-3 py-2 text-xs text-fg [word-break:keep-all]">
            {roomStatusMsg}
          </p>
        ) : null}
        <details className="rounded-lg border border-line bg-canvas p-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-fg [word-break:keep-all]">
            {pick(`활성 컷-락 목록(${activeLeaseList.length}건) 및 영수증·브로드캐스트 해시 확인`, `Inspect Active Leases (${activeLeaseList.length}) & Hash Audit`)}
          </summary>
          <div className="mt-2 space-y-2">
            <ul className="space-y-1 font-mono text-[11px] text-fg-2">
              {activeLeaseList.map((lease) => (
                <li key={lease.leaseId}>{`${lease.cutId} · ${STUDIO_STAGE_LABELS_KO[lease.stage]} · ${lease.holderId} · ${pick("잠금 보호", "locked")}`}</li>
              ))}
            </ul>
            <p className="break-all font-mono text-[11px] text-fg-3">{`Ledger Head SHA-256: ${ledger.headReceiptSha256Hex.slice(0, 24)}…`}</p>
            <p className="break-all font-mono text-[11px] text-fg-3">
              {`DO Room SHA-256: ${roomState.stateSha256Hex.slice(0, 24)}…${lastBroadcast ? ` (broadcast #${lastBroadcast.broadcastSeq})` : ""}`}
            </p>
          </div>
        </details>
      </div>
    </section>
  );
}
