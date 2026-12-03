/**
 * 기획·IP 보호·팬덤 통합 스튜디오 패널 (Calm Atelier · WAI-ARIA 4탭 · <= 600줄).
 *
 * - 번들 하드코딩 서명 키 금지: 주입된 sessionSigningKey 없으면 모든 서명·검증 작업 Fail-Closed 차단.
 * - 목적별 도메인 분리 키("nda-v1" / "canon-v1" / "stego-v1") 파생 및 인증 세션 주체·권한 기반 승인.
 */

import { AlertTriangle, CheckCircle2, Coins, GitBranch, Lock, ScanLine, ShieldCheck } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import { StudioIpDealroomVdrSection } from "./StudioIpDealroomVdrSection";
import { deriveDomainSigningKey } from "./hmac-sha256-primitives";
import {
  DEFAULT_MIN_PSNR_DB, O2O_CHANNEL_LABELS_KO, aggregateO2oFunnelMetrics, buildO2oEditionClaimKey,
  createSampleCoverArtworkRgba, embedInvisibleWatermarkRgba, verifyO2oPhysicalScan,
  type O2oAuthenticityRegistry, type O2oPhysicalChannel,
} from "./invisible-o2o-stego-authenticity";
import {
  PERSONA_USAGE_TYPE_LABELS_KO, createSampleRoyaltyAndEscrowState, recordPersonaUsageSettlement,
  refundUnspentEscrowOnCancellation, releaseMilestoneEscrow, verifyRoyaltyLedgerConservation,
  type PersonaUsageEventType,
} from "./persona-royalty-and-season-escrow-ledger";
import {
  DEAL_MEDIUM_LABELS_KO, DEAL_TERRITORY_LABELS_KO, appendVdrWatermarkAuditEntry,
  buildAvailsMatrix, createSampleIpDealRoomState, generateOptionAgreementDraft, issueNdaAccessToken,
  lockDealOptionCommitment, verifyNdaAccessToken, verifyRightsBomReadiness,
  type DealMedium, type DealTerritory, type OptionLockFailureCode, type VdrWatermarkAuditEntry,
} from "./rights-verified-ip-dealroom-vdr";
import {
  CROSS_MEDIA_DOMAIN_LABELS_KO, STORY_ACT_LABELS_KO, STORY_BEAT_GUIDING_QUESTIONS, createSampleStoryAndCanonState,
  diagnoseEpisodeTensionAndCliche, issueCanonApprovalToken, promoteCanonChangeWithGate,
  simulateCanonBlastRadius, type CanonApprovalToken, type CanonApproverRole,
} from "./story-beat-tension-and-canon-blast-gate";

export type IpDealroomStoryFandomTabId = "dealroom" | "story-canon" | "o2o-stego" | "royalty-escrow";

export interface AuthenticatedCreatorSession {
  readonly actorId: string;
  readonly actorRole: CanonApproverRole;
}

export interface StudioIpDealroomStoryFandomPanelProps {
  readonly initialTab?: IpDealroomStoryFandomTabId;
  /** 외부 세션·테스트에서 명시 주입하는 서명 키(기본값 없음 · 미주입 시 Fail-Closed). */
  readonly sessionSigningKey?: string;
  /** 인증 세션 주체(미주입·비원작자 권한이면 정본 승격 차단). */
  readonly authenticatedSession?: AuthenticatedCreatorSession | null;
}

const TAB_ITEMS: readonly { readonly id: IpDealroomStoryFandomTabId; readonly label: string }[] = [
  { id: "dealroom", label: "B2B IP 딜룸 VDR" },
  { id: "story-canon", label: "서사 곡선·세계관 파급 게이트" },
  { id: "o2o-stego", label: "비가시 O2O 원본 인증" },
  { id: "royalty-escrow", label: "캐릭터 분배·마일스톤 정산 기록" },
];

const OPTION_LOCK_REASON_PREFIX_KO: Readonly<Record<OptionLockFailureCode, string>> = {
  BOM_NOT_VERIFIED: "Rights BOM 미검증 차단",
  INVALID_PROPOSAL_INPUT: "옵션 제안 입력 오류",
  DUPLICATE_COMMITMENT_ID: "계약 ID 중복 차단",
  DOUBLE_OPTION_CONFLICT: "이중 독점 잠금 차단",
};

const FOCUS_STYLE =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4435] forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
const TAB_FORCED_COLORS =
  "forced-colors:aria-selected:bg-[Highlight] forced-colors:aria-selected:text-[HighlightText] forced-colors:aria-selected:border-[Highlight] forced-colors:[forced-color-adjust:none]";
const BTN_PRIMARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-transparent bg-[#1F4435] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#173529] disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_STYLE}`;
const BTN_SECONDARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#182920] hover:bg-[#F3F0E8] disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_STYLE}`;
const FIELD_CLASS = `min-h-11 w-full rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3 py-2 text-xs text-[#182920] ${FOCUS_STYLE}`;
const CARD_CLASS = "rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] p-4 shadow-[0_2px_10px_rgba(31,68,53,0.04)]";

export function StudioIpDealroomStoryFandomPanel({
  initialTab = "dealroom",
  sessionSigningKey,
  authenticatedSession = null,
}: StudioIpDealroomStoryFandomPanelProps = {}): ReactElement {
  const uid = useId();
  const tabRefs = useRef<Partial<Record<IpDealroomStoryFandomTabId, HTMLButtonElement | null>>>({});

  const normalizedMasterKey = typeof sessionSigningKey === "string" ? sessionSigningKey.trim() : "";
  const hasSigningSession = normalizedMasterKey.length > 0;
  const ndaSigningKey = useMemo(() => (hasSigningSession ? deriveDomainSigningKey(normalizedMasterKey, "nda-v1") : ""), [hasSigningSession, normalizedMasterKey]);
  const canonSigningKey = useMemo(() => (hasSigningSession ? deriveDomainSigningKey(normalizedMasterKey, "canon-v1") : ""), [hasSigningSession, normalizedMasterKey]);
  const stegoSigningKey = useMemo(() => (hasSigningSession ? deriveDomainSigningKey(normalizedMasterKey, "stego-v1") : ""), [hasSigningSession, normalizedMasterKey]);

  const [activeTab, setActiveTab] = useState<IpDealroomStoryFandomTabId>(initialTab);
  const [politeStatus, setPoliteStatus] = useState(
    hasSigningSession
      ? "도메인 분리 서명 세션이 연결되었습니다. 각 탭에서 권리·서사·인증·정산 계약을 점검하세요."
      : "서명 세션 키가 주입되지 않아 암호 서명·검증 작업은 Fail-Closed 잠금 상태입니다.",
  );
  const [errorAlert, setErrorAlert] = useState<string | null>(null);
  const [actionCounter, setActionCounter] = useState(1);

  const reportOk = (msg: string): void => { setErrorAlert(null); setPoliteStatus(msg); };
  const reportError = (msg: string): void => { setErrorAlert(msg); };

  const [dealSeed] = useState(() => createSampleIpDealRoomState());
  const [commitments, setCommitments] = useState(dealSeed.commitments);
  const [selectedTerritory, setSelectedTerritory] = useState<DealTerritory>("KR");
  const [selectedMedium, setSelectedMedium] = useState<DealMedium>("drama");
  const [partnerName, setPartnerName] = useState("청람 영상 제작사");
  const [ndaViewerEmail, setNdaViewerEmail] = useState("licensing@studio-partner.example");
  const [ndaViewerOrg, setNdaViewerOrg] = useState("청람 콘텐츠 파트너스");
  const [issuedNdaToken, setIssuedNdaToken] = useState<string | null>(null);
  const [vdrAuditLog, setVdrAuditLog] = useState<readonly VdrWatermarkAuditEntry[]>([]);

  const bomVerification = useMemo(() => verifyRightsBomReadiness(dealSeed.bomAssets), [dealSeed.bomAssets]);
  const availsMatrix = useMemo(
    () => buildAvailsMatrix({ workId: dealSeed.workId, bomVerification, commitments, referenceEpochMs: dealSeed.referenceEpochMs }),
    [bomVerification, commitments, dealSeed.referenceEpochMs, dealSeed.workId],
  );
  const dealProposal = useMemo(() => ({
    commitmentId: `OPT-${selectedTerritory}-${selectedMedium}-${actionCounter}`,
    workId: dealSeed.workId, partnerName: partnerName.trim() || "신규 파트너사",
    territory: selectedTerritory, medium: selectedMedium, exclusivity: "exclusive" as const,
    startEpochMs: dealSeed.referenceEpochMs, endEpochMs: dealSeed.referenceEpochMs + 365 * 24 * 60 * 60 * 1000,
    optionFeeKrw: 60_000_000,
  }), [actionCounter, dealSeed.referenceEpochMs, dealSeed.workId, partnerName, selectedMedium, selectedTerritory]);

  const optionDraft = useMemo(() => generateOptionAgreementDraft({
    workId: dealSeed.workId, workTitleKo: dealSeed.workTitleKo, rightsHolderName: dealSeed.rightsHolderName,
    proposal: dealProposal, bomVerification, existingCommitments: commitments,
  }), [bomVerification, commitments, dealProposal, dealSeed.rightsHolderName, dealSeed.workId, dealSeed.workTitleKo]);

  const [storySeed] = useState(() => createSampleStoryAndCanonState());
  const [beats, setBeats] = useState(storySeed.beats);
  const [canonGraph, setCanonGraph] = useState(storySeed.graph);
  const [canonApprovalToken, setCanonApprovalToken] = useState<CanonApprovalToken | null>(null);
  const [consumedCanonTokenIds, setConsumedCanonTokenIds] = useState<readonly string[]>([]);

  const tensionDiagnosis = useMemo(
    () => diagnoseEpisodeTensionAndCliche({ episodeTitle: storySeed.episodeTitle, privacyPolicy: storySeed.privacyPolicy, beats }),
    [beats, storySeed.episodeTitle, storySeed.privacyPolicy],
  );
  const blastSimulation = useMemo(() => simulateCanonBlastRadius(canonGraph, storySeed.proposal), [canonGraph, storySeed.proposal]);

  const [sourceArtwork] = useState(() => createSampleCoverArtworkRgba(64, 64));
  const [stegoEditionId, setStegoEditionId] = useState("BOOK-VOL1-0001");
  const [o2oChannel, setO2oChannel] = useState<O2oPhysicalChannel>("print-book");
  const [embeddedBuffer, setEmbeddedBuffer] = useState<Uint8ClampedArray | null>(null);
  const [lastPsnrDb, setLastPsnrDb] = useState<number | null>(null);
  const [lastHmacTagHex, setLastHmacTagHex] = useState<string | null>(null);
  const [o2oRegistry, setO2oRegistry] = useState<O2oAuthenticityRegistry>(() => ({
    claimAuthorityMode: "server-ledger-required",
    authorizedEditionCodes: { [buildO2oEditionClaimKey("IP-SILVER-ARCHIVE-01", "BOOK-VOL1-0001")]: "SRV-RWD-VOL1-0001" },
    claimedEditionKeys: [],
    scanRecords: [],
  }));
  const o2oFunnel = useMemo(() => aggregateO2oFunnelMetrics(o2oRegistry), [o2oRegistry]);

  const [financeSeed] = useState(() => createSampleRoyaltyAndEscrowState());
  const [royaltyLedger, setRoyaltyLedger] = useState(financeSeed.ledger);
  const [usageType, setUsageType] = useState<PersonaUsageEventType>("derivative-image");
  const [usageUnits, setUsageUnits] = useState(19);
  const [escrowCampaign, setEscrowCampaign] = useState(financeSeed.campaign);
  const royaltyAudit = useMemo(() => verifyRoyaltyLedgerConservation(royaltyLedger), [royaltyLedger]);

  // P2 #17: 수평 tablist는 ArrowLeft/ArrowRight/Home/End만 처리하며 수정자 키 입력을 무시한다.
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TAB_ITEMS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TAB_ITEMS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TAB_ITEMS[nextIndex].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const handleLockOption = (): void => {
    const res = lockDealOptionCommitment({ bomVerification, existingCommitments: commitments, proposal: dealProposal });
    setActionCounter((c) => c + 1);
    if (res.ok) {
      setCommitments(res.updatedCommitments);
      reportOk(`${DEAL_TERRITORY_LABELS_KO[res.commitment.territory]} · ${DEAL_MEDIUM_LABELS_KO[res.commitment.medium]} 독점 옵션을 잠금 등록했습니다.`);
      return;
    }
    reportError(`${OPTION_LOCK_REASON_PREFIX_KO[res.reasonCode]}: ${res.messageKo}`);
  };

  const handleIssueAndVerifyNda = (): void => {
    if (!hasSigningSession) { reportError("서명 세션 키가 없어 NDA 열람 토큰을 발급할 수 없습니다."); return; }
    try {
      const issuedAtMs = dealSeed.referenceEpochMs + actionCounter * 60_000;
      const issued = issueNdaAccessToken({
        tokenId: `NDA-TOK-${actionCounter}`, workId: dealSeed.workId, viewerEmail: ndaViewerEmail,
        viewerOrg: ndaViewerOrg, ndaAgreementId: `NDA-CASE-${actionCounter.toString().padStart(3, "0")}`,
        issuedAtMs, ttlMs: 7 * 24 * 60 * 60 * 1000, allowedTerritories: [selectedTerritory], allowedMedia: [selectedMedium],
      }, ndaSigningKey);
      const verified = verifyNdaAccessToken(issued.token, ndaSigningKey, issuedAtMs + 5_000);
      setActionCounter((c) => c + 1);
      if (!verified.valid) { reportError(`NDA 토큰 검증 실패: ${verified.messageKo}`); return; }
      setIssuedNdaToken(issued.token);
      setVdrAuditLog((prev) => appendVdrWatermarkAuditEntry({
        log: prev, payload: verified.payload, action: "view-avails",
        resourceLabel: `${DEAL_TERRITORY_LABELS_KO[selectedTerritory]} Avails 매트릭스`, timestampMs: issuedAtMs + 5_000,
      }));
      reportOk(`NDA 열람 토큰 발급 및 검증 완료 · ${verified.watermarkBannerKo}`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : "NDA 열람 토큰 발급 중 오류가 발생했습니다.");
    }
  };

  const handleAdjustBeatTension = (beatId: string, nextScore: number): void => {
    setBeats((prev) => prev.map((b) => (b.beatId === beatId ? { ...b, tensionScore: nextScore } : b)));
    reportOk(`서사 비트(${beatId}) 긴장도를 ${nextScore}점으로 조정해 곡선을 다시 진단했습니다.`);
  };

  const handleIssueCanonToken = (): void => {
    if (!hasSigningSession) { reportError("서명 세션 키가 없어 정본 승인 토큰을 발급할 수 없습니다."); return; }
    if (!authenticatedSession || !authenticatedSession.actorId.trim()) {
      reportError("인증된 창작자 세션이 없어 승인 토큰을 발급할 수 없습니다.");
      return;
    }
    try {
      const nowMs = dealSeed.referenceEpochMs + actionCounter * 60_000;
      const token = issueCanonApprovalToken({
        tokenId: `CANON-APPR-${actionCounter}`, proposal: storySeed.proposal, simulation: blastSimulation,
        approverId: authenticatedSession.actorId, approverRole: authenticatedSession.actorRole,
        approvedAtMs: nowMs, ttlMs: 24 * 60 * 60 * 1000, signingKey: canonSigningKey,
      });
      setCanonApprovalToken(token);
      setActionCounter((c) => c + 1);
      reportOk(`인증 세션(${authenticatedSession.actorId}/${authenticatedSession.actorRole})으로 승인 토큰(${token.tokenId})을 발급했습니다.`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : "정본 승인 토큰 발급에 실패했습니다.");
    }
  };

  const handlePromoteCanon = (useToken: boolean): void => {
    if (!hasSigningSession) { reportError("서명 세션 키가 없어 정본 승격 검증을 수행할 수 없습니다."); return; }
    const result = promoteCanonChangeWithGate({
      graph: canonGraph, proposal: storySeed.proposal, approvalToken: useToken ? canonApprovalToken : null,
      signingKey: canonSigningKey, nowMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
      consumedTokenIds: consumedCanonTokenIds,
    });
    setActionCounter((c) => c + 1);
    setConsumedCanonTokenIds(result.consumedTokenIds);
    if (result.promoted) {
      setCanonGraph(result.updatedGraph);
      setCanonApprovalToken(null);
      reportOk(result.messageKo);
      return;
    }
    reportError(result.messageKo);
  };

  const handleEmbedWatermark = (): void => {
    if (!hasSigningSession) { reportError("서명 세션 키가 없어 비가시 워터마크를 삽입할 수 없습니다."); return; }
    const res = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: sourceArtwork, workId: dealSeed.workId,
      editionId: stegoEditionId, signingKey: stegoSigningKey, minPsnrDb: DEFAULT_MIN_PSNR_DB,
    });
    if (res.ok) {
      const claimKey = buildO2oEditionClaimKey(res.workId, res.editionId);
      setEmbeddedBuffer(res.outputRgba);
      setLastPsnrDb(res.psnrDb);
      setLastHmacTagHex(res.hmacTagHex);
      setO2oRegistry((prev) => ({
        ...prev,
        authorizedEditionCodes: {
          ...(prev.authorizedEditionCodes ?? {}),
          [claimKey]: prev.authorizedEditionCodes?.[claimKey] ?? `SRV-RWD-${res.hmacTagHex.slice(0, 8).toUpperCase()}`,
        },
      }));
      reportOk(`비가시 워터마크 삽입 및 라운드트립 검증 완료 · 수정 블록 Blue PSNR ${res.psnrDb.toFixed(2)} dB (최악 ${res.worstBlockPsnrDb.toFixed(2)} dB)`);
      return;
    }
    reportError(`워터마크 삽입 차단: ${res.messageKo}`);
  };

  const handleScanO2o = (tamper: boolean): void => {
    if (!hasSigningSession) { reportError("서명 세션 키가 없어 O2O 정품 스캔을 검증할 수 없습니다."); return; }
    const targetBuffer = new Uint8ClampedArray(embeddedBuffer ?? sourceArtwork);
    if (tamper) {
      for (let y = 0; y < 16; y += 1) {
        for (let x = 0; x < 16; x += 1) {
          const idx = (y * 64 + x) * 4;
          targetBuffer[idx] = (targetBuffer[idx] + 95) % 256;
          targetBuffer[idx + 1] = (targetBuffer[idx + 1] + 95) % 256;
        }
      }
    }
    const scanOut = verifyO2oPhysicalScan({
      registry: o2oRegistry, width: 64, height: 64, rgba: targetBuffer, signingKey: stegoSigningKey,
      channel: o2oChannel, timestampMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
    });
    setO2oRegistry(scanOut.updatedRegistry);
    setActionCounter((c) => c + 1);
    if (scanOut.rewardIssued) reportOk(scanOut.messageKo);
    else reportError(scanOut.messageKo);
  };

  const handleRecordRoyaltyUsage = (): void => {
    const unitPrice = usageType === "short-video" ? 1_250 : usageType === "derivative-image" ? 777 : 333;
    const res = recordPersonaUsageSettlement({
      ledger: royaltyLedger,
      event: {
        eventId: `EVT-USAGE-${actionCounter.toString().padStart(4, "0")}`, personaId: "PERSONA-SEOYEON-01",
        characterName: "서고 사서 강서연", usageType, unitCount: Math.max(1, Math.trunc(usageUnits)),
        unitPriceKrw: unitPrice, timestampMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
      },
    });
    setActionCounter((c) => c + 1);
    if (res.ok) {
      setRoyaltyLedger(res.updatedLedger);
      reportOk(`${PERSONA_USAGE_TYPE_LABELS_KO[usageType]} ${res.entry.grossAmountKrw.toLocaleString("ko-KR")}원을 시뮬레이션 원장에 1원 오차 없이 분배 기록했습니다.`);
      return;
    }
    reportError(`정산 기록 거부: ${res.messageKo}`);
  };

  const handleReleaseNextMilestone = (): void => {
    const nextLocked = escrowCampaign.milestones.find((m) => m.status === "locked");
    if (!nextLocked) { reportError("해제할 대기 마일스톤이 남아 있지 않습니다."); return; }
    const res = releaseMilestoneEscrow({
      campaign: escrowCampaign, milestoneId: nextLocked.milestoneId,
      proof: {
        deliveredEpisodeCount: nextLocked.requiredEpisodeCount, rightsBomVerified: bomVerification.isDealRoomReady,
        proofHash: `sim-proof-${nextLocked.milestoneId}-${actionCounter}`, verifiedAtMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
        verificationSource: "local-simulation",
      },
    });
    setActionCounter((c) => c + 1);
    if (res.ok) { setEscrowCampaign(res.updatedCampaign); reportOk(res.messageKo); }
    else reportError(res.messageKo);
  };

  const handleCancelAndRefundEscrow = (): void => {
    const res = refundUnspentEscrowOnCancellation(escrowCampaign);
    if (res.ok) { setEscrowCampaign(res.updatedCampaign); reportOk(res.messageKo); }
    else reportError(res.messageKo);
  };

  return (
    <section
      aria-label="IP 딜룸 · 서사 세계관 게이트 · 비가시 O2O 인증 · 정산 배분 시뮬레이션 스튜디오"
      className="flex flex-col gap-5 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] p-5 text-[#182920] [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[#182920] [text-wrap:balance]">
            IP 사업화 딜룸 · 서사 세계관 게이트 · 비가시 O2O 인증 · 로열티 원장
          </h2>
          <p className="text-xs text-[#425A4E]">
            권리 검증과 이중 독점 차단, 기기 로컬 서사 진단, 지각 해시 바인딩 비가시 인증, 1원 단위 정수 원장을 점검합니다.
          </p>
        </div>
        <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#1F4435] tabular-nums">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {hasSigningSession ? "도메인 분리 서명 세션 활성" : "서명 세션 미연결 (Fail-Closed)"}
        </span>
      </header>

      <div role="tablist" aria-orientation="horizontal" aria-label="IP 보호·기획·수익화 작업 탭" className="flex flex-wrap gap-2 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-2">
        {TAB_ITEMS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[tab.id] = el; }}
              id={`${uid}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`${isSelected ? BTN_PRIMARY : BTN_SECONDARY} ${TAB_FORCED_COLORS}`}
            >
              {tab.id === "dealroom" ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {tab.id === "story-canon" ? <GitBranch className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {tab.id === "o2o-stego" ? <ScanLine className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {tab.id === "royalty-escrow" ? <Coins className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3.5 py-2.5 text-xs font-medium text-[#1F4435]">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{politeStatus}</span>
      </div>

      {errorAlert ? (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-[rgba(153,27,27,0.22)] bg-[#FEE2E2] px-3.5 py-2.5 text-xs font-semibold text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorAlert}</span>
        </div>
      ) : null}

      {/* 탭 1: B2B IP 딜룸 VDR */}
      <div id={`${uid}-panel-dealroom`} role="tabpanel" aria-labelledby={`${uid}-tab-dealroom`} hidden={activeTab !== "dealroom"} tabIndex={0}>
        <StudioIpDealroomVdrSection
          workTitleKo={dealSeed.workTitleKo}
          bomVerification={bomVerification}
          availsMatrix={availsMatrix}
          selectedTerritory={selectedTerritory}
          selectedMedium={selectedMedium}
          partnerName={partnerName}
          ndaViewerOrg={ndaViewerOrg}
          ndaViewerEmail={ndaViewerEmail}
          issuedNdaToken={issuedNdaToken}
          vdrAuditLog={vdrAuditLog}
          optionDraft={optionDraft}
          btnPrimaryClass={BTN_PRIMARY}
          fieldClass={FIELD_CLASS}
          cardClass={CARD_CLASS}
          onTerritoryChange={setSelectedTerritory}
          onMediumChange={setSelectedMedium}
          onPartnerNameChange={setPartnerName}
          onNdaViewerOrgChange={setNdaViewerOrg}
          onNdaViewerEmailChange={setNdaViewerEmail}
          onLockOption={handleLockOption}
          onIssueAndVerifyNda={handleIssueAndVerifyNda}
        />
      </div>

      {/* 탭 2: 서사 곡선 · 세계관 파급 게이트 */}
      <div id={`${uid}-panel-story-canon`} role="tabpanel" aria-labelledby={`${uid}-tab-story-canon`} hidden={activeTab !== "story-canon"} tabIndex={0} className="space-y-4">
        <div className={CARD_CLASS}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#182920]">{storySeed.episodeTitle} · 5막 서사 비트 긴장도 곡선</h3>
              <p className="text-xs text-[#425A4E] tabular-nums">
                평균 긴장도 {tensionDiagnosis.averageTension}점 · 진폭 {tensionDiagnosis.tensionRange}점 · 반전 신선도 {tensionDiagnosis.twistFreshnessScore}점 · 예상 {tensionDiagnosis.totalPanels}컷
              </p>
            </div>
            <span className="rounded-full bg-[#E6F0EB] px-3 py-1 text-xs font-semibold text-[#1F4435]">기기 로컬 전용 · AI 비학습 잠금</span>
          </div>
          <svg viewBox="0 0 360 110" role="img" aria-label="5막 에피소드 긴장도 곡선 차트" className="mb-3 h-28 w-full rounded-xl bg-[#F3F0E8] p-2 text-[#1F4435]">
            <polyline fill="none" stroke="currentColor" strokeWidth="2.5" points={tensionDiagnosis.curvePoints.map((pt) => `${20 + pt.xPercent * 3.2},${98 - pt.tensionScore * 0.84}`).join(" ")} />
            {tensionDiagnosis.curvePoints.map((pt) => (
              <circle key={pt.beatId} cx={20 + pt.xPercent * 3.2} cy={98 - pt.tensionScore * 0.84} r="4.5" fill="currentColor" className={pt.hasClicheAlert ? "text-[#92400E]" : "text-[#1F4435]"} />
            ))}
          </svg>
          <div className="grid gap-2.5 md:grid-cols-5">
            {beats.map((beat) => (
              <div key={beat.beatId} className="rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] p-2.5 text-xs">
                <p className="font-semibold text-[#1F4435]">{STORY_ACT_LABELS_KO[beat.act]}</p>
                <p className="mt-0.5 font-medium text-[#182920]">{beat.title}</p>
                <label className="mt-2 block text-[11px] text-[#425A4E] tabular-nums">
                  긴장도 {beat.tensionScore}점
                  <input type="range" min={0} max={100} value={beat.tensionScore} aria-label={`${beat.title} 긴장도`} onChange={(e) => handleAdjustBeatTension(beat.beatId, Number(e.target.value))} className="mt-1 min-h-11 w-full accent-[#1F4435]" />
                </label>
              </div>
            ))}
          </div>
          {tensionDiagnosis.clicheAlerts.length > 0 ? (
            <div className="mt-3 space-y-1.5 rounded-xl bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
              <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />클리셰 집중 구간 경고 ({tensionDiagnosis.clicheAlerts.length}건)</p>
              {tensionDiagnosis.clicheAlerts.map((alert) => <p key={alert.beatId}>{alert.reasonKo}</p>)}
            </div>
          ) : null}
          <details className="mt-3 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-3 text-xs">
            <summary className="min-h-11 cursor-pointer font-semibold text-[#182920] leading-10">5막 질문형 서사 설계 가이드 ({STORY_BEAT_GUIDING_QUESTIONS.length}문항)</summary>
            <ul className="space-y-1.5 text-[#425A4E]">
              {STORY_BEAT_GUIDING_QUESTIONS.map((q) => <li key={q.questionId}><strong className="text-[#182920]">{STORY_ACT_LABELS_KO[q.act]}:</strong> {q.promptKo}</li>)}
            </ul>
          </details>
        </div>

        <div className={CARD_CLASS}>
          <h3 className="text-sm font-bold text-[#182920]">크로스미디어 세계관 파급효과 시뮬레이터 & 창작자 승인 게이트</h3>
          <p className="mt-1 text-xs text-[#425A4E]">{blastSimulation.warningSummaryKo}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {blastSimulation.impactedItems.map((item) => (
              <div key={item.nodeId} className="rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] p-2.5 text-xs tabular-nums">
                <span className="font-semibold text-[#1F4435]">{CROSS_MEDIA_DOMAIN_LABELS_KO[item.domain]}</span>
                <p className="mt-0.5 font-medium text-[#182920]">{item.label}</p>
                <p className="text-[11px] text-[#425A4E]">{item.referenceCode} · {item.hopDistance}단계 파급</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => handlePromoteCanon(false)} className={BTN_SECONDARY}>미승인 정본 승격 시도 (차단 검증)</button>
            <button type="button" onClick={handleIssueCanonToken} className={BTN_SECONDARY}>창작자 승인 토큰 발급</button>
            <button type="button" onClick={() => handlePromoteCanon(true)} disabled={!canonApprovalToken} className={BTN_PRIMARY}>승인 토큰 검증 후 정본 승격</button>
          </div>
        </div>
      </div>

      {/* 탭 3: 비가시 O2O 원본 인증 */}
      <div id={`${uid}-panel-o2o-stego`} role="tabpanel" aria-labelledby={`${uid}-tab-o2o-stego`} hidden={activeTab !== "o2o-stego"} tabIndex={0} className="space-y-4">
        <div className={CARD_CLASS}>
          <h3 className="text-sm font-bold text-[#182920]">지각 해시 바인딩 비가시 주파수 워터마크 & 서버 원장 O2O 정품 스캔</h3>
          <p className="mt-1 text-xs text-[#425A4E]">
            수정 블록 Blue 채널 PSNR {DEFAULT_MIN_PSNR_DB} dB 이상·키 기반 블록 순열·R/G 지각 해시 바인딩을 강제하며 1회성 리워드는 서버/원장 소비 상태로만 발급합니다.
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-[#425A4E]">
              에디션 일련번호
              <input type="text" value={stegoEditionId} onChange={(e) => setStegoEditionId(e.target.value)} className={FIELD_CLASS} />
            </label>
            <label className="space-y-1 text-xs font-medium text-[#425A4E]">
              오프라인 유입 채널
              <select aria-label="오프라인 유입 채널" value={o2oChannel} onChange={(e) => setO2oChannel(e.target.value as O2oPhysicalChannel)} className={FIELD_CLASS}>
                {(Object.keys(O2O_CHANNEL_LABELS_KO) as O2oPhysicalChannel[]).map((ch) => <option key={ch} value={ch}>{O2O_CHANNEL_LABELS_KO[ch]}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={handleEmbedWatermark} className={BTN_PRIMARY}>비가시 워터마크 삽입 (64×64 표지)</button>
            <button type="button" onClick={() => handleScanO2o(false)} className={BTN_SECONDARY}>정품 스캔 & 1회성 리워드 수령</button>
            <button type="button" onClick={() => handleScanO2o(true)} className={BTN_SECONDARY}>위변조 이미지 스캔 차단 시험</button>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-4 tabular-nums">
            <div className="rounded-xl bg-[#F3F0E8] p-3 text-xs"><p className="text-[#425A4E]">수정 블록 Blue PSNR</p><p className="mt-1 text-sm font-bold text-[#1F4435]">{lastPsnrDb !== null ? `${lastPsnrDb.toFixed(2)} dB` : "삽입 대기"}</p></div>
            <div className="rounded-xl bg-[#F3F0E8] p-3 text-xs"><p className="text-[#425A4E]">누적 정품 스캔</p><p className="mt-1 text-sm font-bold text-[#182920]">{o2oFunnel.authenticScans} / {o2oFunnel.totalScans}회</p></div>
            <div className="rounded-xl bg-[#F3F0E8] p-3 text-xs"><p className="text-[#425A4E]">리워드 발급 / 중복 차단</p><p className="mt-1 text-sm font-bold text-[#182920]">{o2oFunnel.rewardsIssued}건 / {o2oFunnel.replayBlocked}건</p></div>
            <div className="rounded-xl bg-[#F3F0E8] p-3 text-xs"><p className="text-[#425A4E]">위변조 차단 / 태그</p><p className="mt-1 truncate text-sm font-bold text-[#991B1B]">{o2oFunnel.counterfeitRejected}건 · {lastHmacTagHex ? lastHmacTagHex.slice(0, 8) : "-"}</p></div>
          </div>
        </div>
      </div>

      {/* 탭 4: 캐릭터 분배 · 시즌 에스크로 원장 */}
      <div id={`${uid}-panel-royalty-escrow`} role="tabpanel" aria-labelledby={`${uid}-tab-royalty-escrow`} hidden={activeTab !== "royalty-escrow"} tabIndex={0} className="space-y-4">
        <div className="rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FEF3C7] px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
          {royaltyLedger.policy.adapterBoundaryNoticeKo}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className={CARD_CLASS}>
            <h3 className="text-sm font-bold text-[#182920]">캐릭터 페르소나 사용량 KRW 정수 자동 분배 원장</h3>
            <p className="mt-1 text-xs text-[#425A4E] tabular-nums">
              시뮬레이션 누적 {royaltyLedger.simulatedTotalGrossKrw.toLocaleString("ko-KR")}원 · 실결제 누적 {royaltyLedger.liveTotalGrossKrw.toLocaleString("ko-KR")}원 · 보존 오차 {royaltyAudit.discrepancyKrw}원
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-[#425A4E]">
                사용 유형
                <select aria-label="페르소나 사용 유형" value={usageType} onChange={(e) => setUsageType(e.target.value as PersonaUsageEventType)} className={FIELD_CLASS}>
                  {(Object.keys(PERSONA_USAGE_TYPE_LABELS_KO) as PersonaUsageEventType[]).map((type) => <option key={type} value={type}>{PERSONA_USAGE_TYPE_LABELS_KO[type]}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#425A4E]">
                발생 건수 (정수)
                <input type="number" min={1} max={10000} value={usageUnits} onChange={(e) => setUsageUnits(Math.max(1, Number(e.target.value) || 1))} className={`${FIELD_CLASS} tabular-nums`} />
              </label>
            </div>
            <button type="button" onClick={handleRecordRoyaltyUsage} className={`mt-3 ${BTN_PRIMARY}`}>사용량 원장 기록 및 1원 단위 분배</button>
            <ul className="mt-3 space-y-1.5 text-xs tabular-nums">
              {royaltyLedger.stakeholders.map((holder) => (
                <li key={holder.stakeholderId} className="flex items-center justify-between rounded-lg bg-[#F3F0E8] px-3 py-2">
                  <span className="font-medium text-[#182920]">{holder.displayName} ({(holder.shareBps / 100).toFixed(2)}%)</span>
                  <strong className="text-[#1F4435]">{(royaltyLedger.simulatedCumulativeByStakeholderKrw[holder.stakeholderId] ?? 0).toLocaleString("ko-KR")}원</strong>
                </li>
              ))}
            </ul>
          </div>

          <div className={CARD_CLASS}>
            <h3 className="text-sm font-bold text-[#182920]">{escrowCampaign.seasonTitleKo} (시뮬레이션 · 실제 예치 아님)</h3>
            <p className="mt-1 text-xs text-[#425A4E] tabular-nums">
              마일스톤 정산 배분 기록(시뮬레이션 · 실제 예치 아님) {escrowCampaign.totalEscrowKrw.toLocaleString("ko-KR")}원 · 확정 {escrowCampaign.totalReleasedKrw.toLocaleString("ko-KR")}원 · 미집행 환산 {escrowCampaign.totalRefundedKrw.toLocaleString("ko-KR")}원
            </p>
            <ul className="mt-3 space-y-2 text-xs tabular-nums">
              {escrowCampaign.milestones.map((ms) => (
                <li key={ms.milestoneId} className="flex items-center justify-between rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] px-3 py-2">
                  <div>
                    <p className="font-semibold text-[#182920]">{ms.episodeRangeLabel}</p>
                    <p className="text-[11px] text-[#425A4E]">배정 {ms.plannedAmountKrw.toLocaleString("ko-KR")}원 ({ms.releaseBps / 100}%)</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ms.status === "verified-released" ? "bg-[#E6F0EB] text-[#1F4435]" : ms.status === "cancelled-refunded" ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#F3F0E8] text-[#425A4E]"}`}>
                    {ms.status === "verified-released" ? "배분 기록 확정" : ms.status === "cancelled-refunded" ? "취소 환산 기록" : "마일스톤 정산 대기(시뮬레이션)"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={handleReleaseNextMilestone} disabled={escrowCampaign.status !== "active"} className={BTN_PRIMARY}>다음 마일스톤 완결 검증 후 배분 기록 확정</button>
              <button type="button" onClick={handleCancelAndRefundEscrow} disabled={escrowCampaign.status !== "active"} className={BTN_SECONDARY}>시즌 중단 · 미집행분 환산 배분 시뮬레이션</button>
            </div>
            {escrowCampaign.refunds.length > 0 ? (
              <ul className="mt-3 space-y-1 rounded-xl bg-[#F3F0E8] p-2.5 text-xs tabular-nums">
                {escrowCampaign.refunds.map((rf) => (
                  <li key={rf.pledgeId} className="flex justify-between"><span>{rf.backerDisplayName}</span><strong>환불 {rf.refundAmountKrw.toLocaleString("ko-KR")}원</strong></li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
