/**
 * 기획·IP 보호·팬덤 통합 스튜디오 패널 (Calm Atelier · WAI-ARIA 4탭 · <= 620줄).
 *
 * 1) B2B IP 딜룸 VDR  2) 서사 곡선·세계관 파급 게이트  3) 비가시 O2O 원본 인증  4) 캐릭터 분배·시즌 에스크로 원장
 */

import { AlertTriangle, CheckCircle2, Coins, FileText, GitBranch, Lock, ScanLine, ShieldCheck } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  DEFAULT_MIN_PSNR_DB, O2O_CHANNEL_LABELS_KO, aggregateO2oFunnelMetrics, createSampleCoverArtworkRgba,
  embedInvisibleWatermarkRgba, verifyO2oPhysicalScan, type O2oAuthenticityRegistry, type O2oPhysicalChannel,
} from "./invisible-o2o-stego-authenticity";
import {
  PERSONA_USAGE_TYPE_LABELS_KO, createSampleRoyaltyAndEscrowState, recordPersonaUsageSettlement,
  refundUnspentEscrowOnCancellation, releaseMilestoneEscrow, verifyRoyaltyLedgerConservation, type PersonaUsageEventType,
} from "./persona-royalty-and-season-escrow-ledger";
import {
  DEAL_MEDIA, DEAL_MEDIUM_LABELS_KO, DEAL_TERRITORIES, DEAL_TERRITORY_LABELS_KO, appendVdrWatermarkAuditEntry,
  buildAvailsMatrix, createSampleIpDealRoomState, generateOptionAgreementDraft, issueNdaAccessToken,
  lockDealOptionCommitment, verifyNdaAccessToken, verifyRightsBomReadiness,
  type DealMedium, type DealTerritory, type VdrWatermarkAuditEntry,
} from "./rights-verified-ip-dealroom-vdr";
import {
  CROSS_MEDIA_DOMAIN_LABELS_KO, STORY_ACT_LABELS_KO, STORY_BEAT_GUIDING_QUESTIONS, createSampleStoryAndCanonState,
  diagnoseEpisodeTensionAndCliche, issueCanonApprovalToken, promoteCanonChangeWithGate,
  simulateCanonBlastRadius, type CanonApprovalToken,
} from "./story-beat-tension-and-canon-blast-gate";

export type IpDealroomStoryFandomTabId = "dealroom" | "story-canon" | "o2o-stego" | "royalty-escrow";

export interface StudioIpDealroomStoryFandomPanelProps {
  readonly initialTab?: IpDealroomStoryFandomTabId;
  readonly localPreviewKey?: string;
}

const TAB_ITEMS: readonly { readonly id: IpDealroomStoryFandomTabId; readonly label: string }[] = [
  { id: "dealroom", label: "B2B IP 딜룸 VDR" },
  { id: "story-canon", label: "서사 곡선·세계관 파급 게이트" },
  { id: "o2o-stego", label: "비가시 O2O 원본 인증" },
  { id: "royalty-escrow", label: "캐릭터 분배·시즌 에스크로 원장" },
];

const FOCUS_STYLE =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4435] forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[Highlight]";
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100";
const BTN_PRIMARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#1F4435] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#173529] disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_STYLE}`;
const BTN_SECONDARY = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#182920] hover:bg-[#F3F0E8] disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_STYLE}`;
const FIELD_CLASS = `min-h-11 w-full rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3 py-2 text-xs text-[#182920] ${FOCUS_STYLE}`;
const CARD_CLASS = "rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] p-4 shadow-[0_2px_10px_rgba(31,68,53,0.04)]";
const DEMO_LOCAL_PREVIEW_SALT = "toonstudio-local-preview-only-signing-salt";

export function StudioIpDealroomStoryFandomPanel({
  initialTab = "dealroom",
  localPreviewKey = DEMO_LOCAL_PREVIEW_SALT,
}: StudioIpDealroomStoryFandomPanelProps = {}): ReactElement {
  const uid = useId();
  const tabRefs = useRef<Partial<Record<IpDealroomStoryFandomTabId, HTMLButtonElement | null>>>({});

  const [activeTab, setActiveTab] = useState<IpDealroomStoryFandomTabId>(initialTab);
  const [liveStatus, setLiveStatus] = useState("로컬 결정론 검증 엔진이 준비되었습니다. 각 탭에서 권리·서사·인증·정산 계약을 즉시 점검하세요.");
  const [actionCounter, setActionCounter] = useState(1);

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
  const [o2oRegistry, setO2oRegistry] = useState<O2oAuthenticityRegistry>({ claimedEditionKeys: [], scanRecords: [] });
  const o2oFunnel = useMemo(() => aggregateO2oFunnelMetrics(o2oRegistry), [o2oRegistry]);

  const [financeSeed] = useState(() => createSampleRoyaltyAndEscrowState());
  const [royaltyLedger, setRoyaltyLedger] = useState(financeSeed.ledger);
  const [usageType, setUsageType] = useState<PersonaUsageEventType>("derivative-image");
  const [usageUnits, setUsageUnits] = useState(19);
  const [escrowCampaign, setEscrowCampaign] = useState(financeSeed.campaign);
  const royaltyAudit = useMemo(() => verifyRoyaltyLedgerConservation(royaltyLedger), [royaltyLedger]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % TAB_ITEMS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (currentIndex - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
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
      setLiveStatus(`${DEAL_TERRITORY_LABELS_KO[res.commitment.territory]} · ${DEAL_MEDIUM_LABELS_KO[res.commitment.medium]} 독점 옵션을 잠금 등록했습니다.`);
      return;
    }
    setLiveStatus(`이중 독점 잠금 차단: ${res.messageKo}`);
  };

  const handleIssueAndVerifyNda = (): void => {
    const issuedAtMs = dealSeed.referenceEpochMs + actionCounter * 60_000;
    const issued = issueNdaAccessToken({
      tokenId: `NDA-TOK-${actionCounter}`, workId: dealSeed.workId, viewerEmail: ndaViewerEmail,
      viewerOrg: ndaViewerOrg, ndaAgreementId: `NDA-CASE-${actionCounter.toString().padStart(3, "0")}`,
      issuedAtMs, ttlMs: 7 * 24 * 60 * 60 * 1000, allowedTerritories: [selectedTerritory], allowedMedia: [selectedMedium],
    }, localPreviewKey);
    const verified = verifyNdaAccessToken(issued.token, localPreviewKey, issuedAtMs + 5_000);
    setActionCounter((c) => c + 1);
    if (verified.valid) {
      setIssuedNdaToken(issued.token);
      setVdrAuditLog((prev) => appendVdrWatermarkAuditEntry({
        log: prev, payload: verified.payload, action: "view-avails",
        resourceLabel: `${DEAL_TERRITORY_LABELS_KO[selectedTerritory]} Avails 매트릭스`, timestampMs: issuedAtMs + 5_000,
      }));
      setLiveStatus(`NDA 열람 토큰 발급 및 검증 완료 · ${verified.watermarkBannerKo}`);
    }
  };

  const handleAdjustBeatTension = (beatId: string, nextScore: number): void => {
    setBeats((prev) => prev.map((b) => (b.beatId === beatId ? { ...b, tensionScore: nextScore } : b)));
    setLiveStatus(`서사 비트(${beatId}) 긴장도를 ${nextScore}점으로 조정해 곡선을 다시 진단했습니다.`);
  };

  const handleIssueCanonToken = (): void => {
    const nowMs = dealSeed.referenceEpochMs + actionCounter * 60_000;
    const token = issueCanonApprovalToken({
      tokenId: `CANON-APPR-${actionCounter}`, proposal: storySeed.proposal, simulation: blastSimulation,
      approverId: "creator-seoyeon", approverRole: "creator-owner", approvedAtMs: nowMs,
      ttlMs: 24 * 60 * 60 * 1000, signingKey: localPreviewKey,
    });
    setCanonApprovalToken(token);
    setActionCounter((c) => c + 1);
    setLiveStatus(`창작자 정본 승인 토큰(${token.tokenId})을 발급했습니다. 이제 정본 승격이 가능합니다.`);
  };

  const handlePromoteCanon = (useToken: boolean): void => {
    const result = promoteCanonChangeWithGate({
      graph: canonGraph, proposal: storySeed.proposal, approvalToken: useToken ? canonApprovalToken : null,
      signingKey: localPreviewKey, nowMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
    });
    setActionCounter((c) => c + 1);
    if (result.promoted) { setCanonGraph(result.updatedGraph); setCanonApprovalToken(null); }
    setLiveStatus(result.messageKo);
  };

  const handleEmbedWatermark = (): void => {
    const res = embedInvisibleWatermarkRgba({
      width: 64, height: 64, rgba: sourceArtwork, workId: dealSeed.workId,
      editionId: stegoEditionId, signingKey: localPreviewKey, minPsnrDb: DEFAULT_MIN_PSNR_DB,
    });
    if (res.ok) {
      setEmbeddedBuffer(res.outputRgba);
      setLastPsnrDb(res.psnrDb);
      setLastHmacTagHex(res.hmacTagHex);
      setLiveStatus(`비가시 주파수 워터마크 삽입 완료 · PSNR ${res.psnrDb.toFixed(2)} dB (기준 ${DEFAULT_MIN_PSNR_DB} dB 이상 통과)`);
      return;
    }
    setLiveStatus(`워터마크 삽입 차단: ${res.messageKo}`);
  };

  const handleScanO2o = (tamper: boolean): void => {
    const targetBuffer = new Uint8ClampedArray(embeddedBuffer ?? sourceArtwork);
    if (tamper) {
      for (let i = 0; i < 64 * 4; i += 4) targetBuffer[i + 2] = (targetBuffer[i + 2] + 95) % 256;
    }
    const scanOut = verifyO2oPhysicalScan({
      registry: o2oRegistry, width: 64, height: 64, rgba: targetBuffer, signingKey: localPreviewKey,
      channel: o2oChannel, timestampMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
    });
    setO2oRegistry(scanOut.updatedRegistry);
    setActionCounter((c) => c + 1);
    setLiveStatus(scanOut.messageKo);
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
      setLiveStatus(`${PERSONA_USAGE_TYPE_LABELS_KO[usageType]} ${res.entry.grossAmountKrw.toLocaleString("ko-KR")}원을 1원 오차 없이 자동 분배 기록했습니다.`);
      return;
    }
    setLiveStatus(`정산 기록 거부: ${res.messageKo}`);
  };

  const handleReleaseNextMilestone = (): void => {
    const nextLocked = escrowCampaign.milestones.find((m) => m.status === "locked");
    if (!nextLocked) { setLiveStatus("해제할 대기 마일스톤이 남아 있지 않습니다."); return; }
    const res = releaseMilestoneEscrow({
      campaign: escrowCampaign, milestoneId: nextLocked.milestoneId,
      proof: {
        deliveredEpisodeCount: nextLocked.requiredEpisodeCount, rightsBomVerified: true,
        proofHash: `proof-${nextLocked.milestoneId}-${actionCounter}`, verifiedAtMs: dealSeed.referenceEpochMs + actionCounter * 60_000,
      },
    });
    setActionCounter((c) => c + 1);
    if (res.ok) setEscrowCampaign(res.updatedCampaign);
    setLiveStatus(res.messageKo);
  };

  const handleCancelAndRefundEscrow = (): void => {
    const res = refundUnspentEscrowOnCancellation(escrowCampaign);
    if (res.ok) setEscrowCampaign(res.updatedCampaign);
    setLiveStatus(res.messageKo);
  };

  return (
    <section
      aria-label="IP 딜룸 · 서사 세계관 게이트 · 비가시 O2O 인증 · 로열티 에스크로 통합 스튜디오"
      className="flex flex-col gap-5 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] p-5 text-[#182920] [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-[#182920] [text-wrap:balance]">
            IP 사업화 딜룸 · 서사 세계관 게이트 · 비가시 O2O 인증 · 로열티 원장
          </h2>
          <p className="text-xs text-[#425A4E]">
            권리 검증과 이중 독점 차단, 기기 로컬 서사 진단, 원본 비가시 인증, 1원 단위 정수 정산 원장을 한 화면에서 점검합니다.
          </p>
        </div>
        <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[rgba(34,62,48,0.12)] bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#1F4435] tabular-nums">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          100% 기기 로컬 우선 · AI 비학습 보증
        </span>
      </header>

      <div role="tablist" aria-label="IP 보호·기획·수익화 작업 탭" className="flex flex-wrap gap-2 rounded-2xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-2">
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
              className={isSelected ? BTN_PRIMARY : BTN_SECONDARY}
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
        <span>{liveStatus}</span>
      </div>

      {/* 탭 1: B2B IP 딜룸 VDR */}
      <div id={`${uid}-panel-dealroom`} role="tabpanel" aria-labelledby={`${uid}-tab-dealroom`} hidden={activeTab !== "dealroom"} tabIndex={0} className="space-y-4">
        <div className={CARD_CLASS}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#182920]">{dealSeed.workTitleKo} · 권리 검증 완료 Avails 매트릭스</h3>
              <p className="text-xs text-[#425A4E] tabular-nums">
                Rights BOM {bomVerification.clearedAssets}/{bomVerification.totalAssets}건 통과 · 인간 제작 비중 {Math.round(bomVerification.averageHumanAuthoredRatio * 100)}% · 거래 가능 {availsMatrix.availableCount}셀 · 독점 잠금 {availsMatrix.exclusiveLockedCount}셀
              </p>
            </div>
            <span className="rounded-full bg-[#E6F0EB] px-3 py-1 text-xs font-semibold text-[#1F4435]">
              {bomVerification.isDealRoomReady ? "Rights BOM 검증 통과" : "BOM 보류"}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] text-[#425A4E]">
                  <th className="px-2.5 py-2 font-semibold">지역 \ 매체</th>
                  {DEAL_MEDIA.map((m) => <th key={m} className="px-2 py-2 font-semibold">{DEAL_MEDIUM_LABELS_KO[m]}</th>)}
                </tr>
              </thead>
              <tbody>
                {DEAL_TERRITORIES.map((territory) => (
                  <tr key={territory} className="border-b border-[rgba(34,62,48,0.12)]">
                    <th scope="row" className="px-2.5 py-2 font-semibold text-[#182920]">{DEAL_TERRITORY_LABELS_KO[territory]}</th>
                    {DEAL_MEDIA.map((medium) => {
                      const isLocked = availsMatrix.cells.find((c) => c.territory === territory && c.medium === medium)?.status === "exclusive-locked";
                      return (
                        <td key={medium} className="px-2 py-1.5">
                          <span className={`inline-block rounded-md px-2 py-1 text-[11px] font-semibold ${isLocked ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#E6F0EB] text-[#1F4435]"}`}>
                            {isLocked ? "독점 잠금" : "거래 가능"}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className={CARD_CLASS}>
            <h3 className="mb-3 text-sm font-bold text-[#182920]">이중 독점 계약 자동 잠금 시험</h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-[#425A4E]">
                대상 지역
                <select aria-label="옵션 대상 지역" value={selectedTerritory} onChange={(e) => setSelectedTerritory(e.target.value as DealTerritory)} className={FIELD_CLASS}>
                  {DEAL_TERRITORIES.map((t) => <option key={t} value={t}>{DEAL_TERRITORY_LABELS_KO[t]}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#425A4E]">
                대상 매체
                <select aria-label="옵션 대상 매체" value={selectedMedium} onChange={(e) => setSelectedMedium(e.target.value as DealMedium)} className={FIELD_CLASS}>
                  {DEAL_MEDIA.map((m) => <option key={m} value={m}>{DEAL_MEDIUM_LABELS_KO[m]}</option>)}
                </select>
              </label>
            </div>
            <label className="mt-2.5 block space-y-1 text-xs font-medium text-[#425A4E]">
              계약 파트너사
              <input type="text" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} className={FIELD_CLASS} />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={handleLockOption} className={BTN_PRIMARY}>독점 옵션 잠금 등록</button>
            </div>
            <details className="mt-3 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-3 text-xs">
              <summary className="min-h-11 cursor-pointer font-semibold text-[#182920] leading-10">
                <FileText className="mr-1.5 inline h-3.5 w-3.5" aria-hidden="true" />
                표준 옵션 계약 초안 및 외부 전자서명 경계 보기
              </summary>
              <p className="mb-2 text-[#92400E]">{optionDraft.legalBoundaryNoticeKo}</p>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-[#FFFFFF] p-2.5 text-[11px] text-[#182920]">{optionDraft.markdownKo}</pre>
            </details>
          </div>

          <div className={CARD_CLASS}>
            <h3 className="mb-3 text-sm font-bold text-[#182920]">NDA 만료 열람 토큰 & 워터마크 감사 로그</h3>
            <div className="space-y-2.5">
              <label className="block space-y-1 text-xs font-medium text-[#425A4E]">
                열람 파트너 기관
                <input type="text" value={ndaViewerOrg} onChange={(e) => setNdaViewerOrg(e.target.value)} className={FIELD_CLASS} />
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#425A4E]">
                NDA 서명자 이메일
                <input type="email" value={ndaViewerEmail} onChange={(e) => setNdaViewerEmail(e.target.value)} className={FIELD_CLASS} />
              </label>
              <button type="button" onClick={handleIssueAndVerifyNda} className={BTN_PRIMARY}>HMAC-SHA-256 만료 토큰 발급 및 열람 기록</button>
              {issuedNdaToken ? <p className="truncate rounded-lg bg-[#F3F0E8] px-2.5 py-2 text-[11px] text-[#425A4E] tabular-nums">최근 토큰: {issuedNdaToken.slice(0, 48)}…</p> : null}
              <ul className="space-y-1.5 text-xs text-[#425A4E] tabular-nums">
                {vdrAuditLog.length === 0 ? <li>아직 기록된 NDA 열람 감사 로그가 없습니다.</li> : vdrAuditLog.map((entry) => (
                  <li key={entry.entryId} className="rounded-lg bg-[#F3F0E8] px-2.5 py-1.5">
                    #{entry.sequence} · {entry.viewerOrg} · {entry.watermarkCode} · {entry.resourceLabel}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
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
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              points={tensionDiagnosis.curvePoints.map((pt) => `${20 + pt.xPercent * 3.2},${98 - pt.tensionScore * 0.84}`).join(" ")}
            />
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
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                클리셰 집중 구간 경고 ({tensionDiagnosis.clicheAlerts.length}건)
              </p>
              {tensionDiagnosis.clicheAlerts.map((alert) => <p key={alert.beatId}>{alert.reasonKo}</p>)}
            </div>
          ) : null}

          <details className="mt-3 rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#F3F0E8] p-3 text-xs">
            <summary className="min-h-11 cursor-pointer font-semibold text-[#182920] leading-10">5막 질문형 서사 설계 가이드 ({STORY_BEAT_GUIDING_QUESTIONS.length}문항)</summary>
            <ul className="space-y-1.5 text-[#425A4E]">
              {STORY_BEAT_GUIDING_QUESTIONS.map((q) => (
                <li key={q.questionId}><strong className="text-[#182920]">{STORY_ACT_LABELS_KO[q.act]}:</strong> {q.promptKo}</li>
              ))}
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
          <h3 className="text-sm font-bold text-[#182920]">디자인 100% 보존 비가시 주파수 워터마크 & O2O 정품 스캔</h3>
          <p className="mt-1 text-xs text-[#425A4E]">
            8×8 블록 중주파수 DCT·QIM 임베딩으로 시각 품질 PSNR {DEFAULT_MIN_PSNR_DB} dB 이상을 강제하며, 오프라인 1회성 팬 리워드 중복 스캔을 차단합니다.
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
            <div className="rounded-xl bg-[#F3F0E8] p-3 text-xs"><p className="text-[#425A4E]">측정 PSNR</p><p className="mt-1 text-sm font-bold text-[#1F4435]">{lastPsnrDb !== null ? `${lastPsnrDb.toFixed(2)} dB` : "삽입 대기"}</p></div>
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
              누적 매출 {royaltyLedger.totalGrossKrw.toLocaleString("ko-KR")}원 · 최대 잉여법 보존 오차 {royaltyAudit.discrepancyKrw}원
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
                  <strong className="text-[#1F4435]">{(royaltyLedger.cumulativeByStakeholderKrw[holder.stakeholderId] ?? 0).toLocaleString("ko-KR")}원</strong>
                </li>
              ))}
            </ul>
          </div>

          <div className={CARD_CLASS}>
            <h3 className="text-sm font-bold text-[#182920]">{escrowCampaign.seasonTitleKo}</h3>
            <p className="mt-1 text-xs text-[#425A4E] tabular-nums">
              총 에스크로 {escrowCampaign.totalEscrowKrw.toLocaleString("ko-KR")}원 · 해제 {escrowCampaign.totalReleasedKrw.toLocaleString("ko-KR")}원 · 환불 {escrowCampaign.totalRefundedKrw.toLocaleString("ko-KR")}원
            </p>
            <ul className="mt-3 space-y-2 text-xs tabular-nums">
              {escrowCampaign.milestones.map((ms) => (
                <li key={ms.milestoneId} className="flex items-center justify-between rounded-xl border border-[rgba(34,62,48,0.12)] bg-[#FAF8F3] px-3 py-2">
                  <div>
                    <p className="font-semibold text-[#182920]">{ms.episodeRangeLabel}</p>
                    <p className="text-[11px] text-[#425A4E]">배정 {ms.plannedAmountKrw.toLocaleString("ko-KR")}원 ({ms.releaseBps / 100}%)</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ms.status === "verified-released" ? "bg-[#E6F0EB] text-[#1F4435]" : ms.status === "cancelled-refunded" ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#F3F0E8] text-[#425A4E]"}`}>
                    {ms.status === "verified-released" ? "검증 해제" : ms.status === "cancelled-refunded" ? "취소 환불" : "에스크로 잠금"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={handleReleaseNextMilestone} disabled={escrowCampaign.status !== "active"} className={BTN_PRIMARY}>다음 마일스톤 완결 검증 후 정산 해제</button>
              <button type="button" onClick={handleCancelAndRefundEscrow} disabled={escrowCampaign.status !== "active"} className={BTN_SECONDARY}>시즌 중단 · 미집행분 후원자 자동 환불 계산</button>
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
