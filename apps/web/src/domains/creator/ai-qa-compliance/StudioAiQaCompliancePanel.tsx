import "./ai-qa-compliance.css";

import {
  Compass,
  Globe2,
  MapPin,
  Paintbrush2,
  ShieldAlert,
  ShieldCheck,
  SpellCheck,
} from "lucide-react";
import { useId, useMemo, useState } from "react";

import {
  ContinuityTabView,
  GrammarRegisterTabView,
  RegionalComplianceTabView,
} from "./AiQaContinuityTabs";
import {
  CommercialRightsGateTabView,
  MultilingualBalloonTabView,
  PixelHunterTabView,
  VoicePinWipeTabView,
} from "./AiQaPixelLicenseVoiceTabs";
import { PastedDialogueQaSection } from "./PastedDialogueQaSection";
import {
  SAMPLE_COMPLIANCE_CUTS,
  SAMPLE_CONTINUITY_CUTS,
  SAMPLE_DIALOGUE_BALLOONS,
  SAMPLE_SPEECH_CONTRACTS,
  applyComplianceRemediationPatch,
  auditEyeLineAndPropContinuity,
  auditKoreanGrammarAndSpeechRegister,
  scanRegionalComplianceAndBrands,
  type AgeRatingTier,
  type ComplianceRegion,
} from "./webtoon-ai-qa-continuity-engine";
import {
  SAMPLE_EPISODE_ASSET_USAGES,
  SAMPLE_MULTILINGUAL_BALLOONS,
  auditMultilingualBalloonOverflow,
  createSampleWebtoonPixelGrid,
  parseVoiceQaFeedbackToPin,
  replaceBlockedAssetWithSafeAlternative,
  scanPixelArtifactsAndCleanup,
  transitionVoicePinApproval,
  verifyCommercialRightsGate,
  type EpisodeAssetUsage,
  type PixelQaGridInput,
  type SupportedQaLocale,
  type VoiceQaFeedbackPinTicket,
} from "./webtoon-pixel-license-voice-qa-engine";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type AiQaTabId =
  | "compliance"
  | "grammar"
  | "continuity"
  | "pixel"
  | "multilingual"
  | "rights"
  | "voice";

const SAMPLE_EPISODE_ID = "sample-episode";

/**
 * 위쪽은 작가가 붙여 넣은 대사를 실제로 확인하는 칸, 아래쪽은 예시 회차로 검수 7종을 보여 주는 칸이다.
 * 아래쪽 상태는 모두 예시 데이터라, 안내 문구가 내 원고를 바꿨거나 판정했다고 말하지 않게 한다.
 */
export function StudioAiQaCompliancePanel() {
  const bt = useBilingual("StudioAiQaCompliancePanel");
  const sampleTitleId = useId();
  const [activeTab, setActiveTab] = useState<AiQaTabId>("compliance");
  const [statusMessage, setStatusMessage] = useState<string>("");

  // 1) 국가별 심의 & 상표권 로고 스캐너 상태
  const [region, setRegion] = useState<ComplianceRegion>("KR");
  const [rating, setRating] = useState<AgeRatingTier>("12+");
  const [appliedRemediationIds, setAppliedRemediationIds] = useState<readonly string[]>([]);

  const complianceReport = useMemo(
    () => scanRegionalComplianceAndBrands({ region, targetRating: rating, cuts: SAMPLE_COMPLIANCE_CUTS }),
    [region, rating],
  );
  const compliancePatch = useMemo(
    () => applyComplianceRemediationPatch(complianceReport, appliedRemediationIds),
    [complianceReport, appliedRemediationIds],
  );

  // 2) 한국어 맞춤법 + 캐릭터 말투 일관성
  const [appliedBalloonIds, setAppliedBalloonIds] = useState<readonly string[]>([]);
  const grammarReport = useMemo(
    () => auditKoreanGrammarAndSpeechRegister(SAMPLE_SPEECH_CONTRACTS, SAMPLE_DIALOGUE_BALLOONS),
    [],
  );

  // 3) 180도 시선 법칙 & 소품 좌우 연속성
  const continuityReport = useMemo(() => auditEyeLineAndPropContinuity(SAMPLE_CONTINUITY_CUTS), []);

  // 4) 픽셀 빈틈·넘침·잔여물 헌터
  const [pixelGrid, setPixelGrid] = useState<PixelQaGridInput>(() => createSampleWebtoonPixelGrid());
  const [pixelCleaned, setPixelCleaned] = useState(false);
  const pixelReport = useMemo(() => scanPixelArtifactsAndCleanup(pixelGrid), [pixelGrid]);

  // 5) 7개국어 번역 말풍선 교정
  const [selectedLocale, setSelectedLocale] = useState<SupportedQaLocale | "all">("all");
  const multilingualReport = useMemo(
    () => auditMultilingualBalloonOverflow(SAMPLE_MULTILINGUAL_BALLOONS),
    [],
  );

  // 6) 상업 라이선스 차단 게이트 (Fail-Closed)
  const [assetUsages, setAssetUsages] = useState<readonly EpisodeAssetUsage[]>(SAMPLE_EPISODE_ASSET_USAGES);
  const rightsReport = useMemo(
    () =>
      verifyCommercialRightsGate({
        episodeId: SAMPLE_EPISODE_ID,
        checkDateIso: "2026-11-22",
        usedAssets: assetUsages,
      }),
    [assetUsages],
  );

  // 7) PD/AD 음성 피드백 컷 핀 + 와이프 승인
  const [transcriptInput, setTranscriptInput] = useState("14컷 주인공 눈빛 더 날카롭게");
  const [voiceTickets, setVoiceTickets] = useState<readonly VoiceQaFeedbackPinTicket[]>(() => [
    parseVoiceQaFeedbackToPin({
      transcript: "14컷 주인공 눈빛 더 날카롭게",
      speakerRole: "PD",
      ticketSeq: 1,
    }),
  ]);
  const [activeTicketId, setActiveTicketId] = useState<string>("vpin-c14-1");

  const handleToggleRemediation = (findingId: string) => {
    setAppliedRemediationIds((prev) =>
      prev.includes(findingId) ? prev.filter((id) => id !== findingId) : [...prev, findingId],
    );
    setStatusMessage(
      bt(
        "예시 결과만 다시 계산했어요. 실제 레이어는 만들지 않았어요.",
        "Updated the sample result only. No real layer was created.",
      ),
    );
  };

  const handleApplyAllRemediations = () => {
    const allIds = complianceReport.findings.map((item) => item.id);
    setAppliedRemediationIds(allIds);
    setStatusMessage(
      bt(
        "예시에서 찾은 {count}건을 모두 가린 것으로 표시했어요. 실제 레이어는 만들지 않았어요.",
        "Marked all {count} sample findings as covered. No real layers were created.",
      ).replace("{count}", String(allIds.length)),
    );
  };

  const handleApplyAllGrammarFixes = () => {
    setAppliedBalloonIds(SAMPLE_DIALOGUE_BALLOONS.map((b) => b.balloonId));
    setStatusMessage(
      bt(
        "예시 말풍선에 교정안을 반영한 것으로 표시했어요. 내 원고의 대사는 그대로예요.",
        "Marked the corrections as applied in the sample balloons. Your own dialogue is unchanged.",
      ),
    );
  };

  const handleRunPixelCleanup = () => {
    setPixelGrid((prev) => ({ ...prev, colorRgba: pixelReport.cleanedRgba }));
    setPixelCleaned(true);
    setStatusMessage(
      bt(
        "예시 그림의 결함 {count}건({pixels}px)을 지웠어요. 내 그림은 그대로예요.",
        "Cleaned up {count} defects ({pixels}px) in the sample image. Your artwork is unchanged.",
      )
        .replace("{count}", String(pixelReport.artifacts.length))
        .replace("{pixels}", String(pixelReport.totalAffectedPixels)),
    );
  };

  const handleResetPixelSample = () => {
    setPixelGrid(createSampleWebtoonPixelGrid());
    setPixelCleaned(false);
    setStatusMessage(
      bt("예시 그림을 처음 상태로 되돌렸어요.", "Restored the sample image to its original state."),
    );
  };

  const handleSwapAsset = (assetId: string, alternativeId: string) => {
    setAssetUsages((prev) => replaceBlockedAssetWithSafeAlternative(prev, assetId, alternativeId));
    setStatusMessage(
      bt(
        "예시 소재 1개를 바꿔 봤어요. 내 작품의 소재는 그대로예요.",
        "Swapped one sample asset. The assets in your work are unchanged.",
      ),
    );
  };

  const handleSwapAllSafeAssets = () => {
    setAssetUsages((prev) => {
      let next = prev;
      for (const violation of rightsReport.violations) {
        const firstAlt = violation.recommendedAlternatives[0];
        if (firstAlt) {
          next = replaceBlockedAssetWithSafeAlternative(next, violation.assetId, firstAlt.alternativeId);
        }
      }
      return next;
    });
    setStatusMessage(
      bt(
        "예시에서 막힌 소재를 모두 바꿔 봤어요. 내 작품을 확인한 결과가 아니에요.",
        "Swapped every blocked asset in the sample. This isn't a check of your own work.",
      ),
    );
  };

  const handleCreateVoicePin = (transcript: string, role: "PD" | "AD" = "PD") => {
    const trimmed = transcript.trim();
    if (!trimmed) return;
    const nextTicket = parseVoiceQaFeedbackToPin({
      transcript: trimmed,
      speakerRole: role,
      ticketSeq: voiceTickets.length + 1,
    });
    setVoiceTickets((prev) => [nextTicket, ...prev]);
    setActiveTicketId(nextTicket.ticketId);
    setStatusMessage(
      bt(
        "예시 목록에 {cut}컷 핀을 추가했어요. 저장하거나 담당자에게 보내지는 않았어요.",
        "Added a pin for cut {cut} to the sample list. It wasn't saved or sent to anyone.",
      ).replace("{cut}", String(nextTicket.cutNumber)),
    );
  };

  const handleUpdateTicket = (ticketId: string, updater: (ticket: VoiceQaFeedbackPinTicket) => VoiceQaFeedbackPinTicket) => {
    setVoiceTickets((prev) => prev.map((item) => (item.ticketId === ticketId ? updater(item) : item)));
  };

  const approvedTicketCount = voiceTickets.filter((t) => t.status === "approved").length;

  return (
    <div className="qa-shell" data-testid="studio-ai-qa-compliance-panel">
      <PastedDialogueQaSection />

      <section className="qa-sample" data-testid="qa-sample-section" aria-labelledby={sampleTitleId}>
        <h2 id={sampleTitleId} className="qa-title">
          {bt("예시로 보는 검수 7종", "Seven review examples")}
        </h2>
        <p className="qa-subtitle">
          {bt(
            "심의·상표, 맞춤법·말투, 시선·소품, 채색 결함, 7개국어 말풍선, 소재 라이선스, 피드백 핀을 어떻게 검수하는지 예시 회차로 보여 줘요.",
            "A sample episode shows how ratings and brands, spelling and tone, eyelines and props, coloring defects, balloons in seven languages, asset licenses, and feedback pins are reviewed.",
          )}
        </p>
        <p className="qa-sample-notice" data-testid="qa-sample-notice">
          <span className="qa-badge" data-tone="warn">
            {bt("예시 데이터", "Sample data")}
          </span>
          <span>
            {bt(
              "아래 점수와 판정은 모두 예시 회차의 결과예요. 버튼을 눌러도 예시만 바뀌고 내 원고나 레이어, 결재 상태는 바뀌지 않아요.",
              "Every score and verdict below comes from the sample episode, which is in Korean. The buttons change only the sample; they don't change your manuscript, layers, or approvals.",
            )}
          </span>
        </p>

        <div className="qa-kpi-grid">
          <div className="qa-kpi-card">
            <div className="qa-kpi-label">{bt("글로벌 심의·상표", "Regional Compliance")}</div>
            <div
              className="qa-kpi-value"
              data-tone={compliancePatch.updatedVerdict === "BLOCKED" ? "bad" : compliancePatch.updatedVerdict === "REVIEW" ? "warn" : "good"}
            >
              {compliancePatch.updatedVerdict} ({region} {rating})
            </div>
          </div>
          <div className="qa-kpi-card">
            <div className="qa-kpi-label">{bt("맞춤법·말투 / 연속성", "Grammar / Continuity")}</div>
            <div className="qa-kpi-value" data-tone={continuityReport.verdict === "BLOCKED" ? "warn" : "good"}>
              {bt("{grammar}점 / {continuity}점", "{grammar} / {continuity} points")
                .replace("{grammar}", String(grammarReport.consistencyScore))
                .replace("{continuity}", String(continuityReport.continuityScore))}
            </div>
          </div>
          <div className="qa-kpi-card">
            <div className="qa-kpi-label">{bt("채색 결함 · 7개국어", "Coloring defects · 7 languages")}</div>
            <div className="qa-kpi-value" data-tone={pixelReport.artifacts.length === 0 ? "good" : "warn"}>
              {bt("결함 {defects}건 · 줄바꿈 교정 {fixed}건", "{defects} defects · {fixed} rewrapped")
                .replace("{defects}", String(pixelReport.artifacts.length))
                .replace("{fixed}", String(multilingualReport.autoFixedCount))}
            </div>
          </div>
          <div className="qa-kpi-card">
            <div className="qa-kpi-label">{bt("소재 라이선스 · 피드백 핀", "Asset licenses · Feedback pins")}</div>
            <div className="qa-kpi-value" data-tone={rightsReport.canPublish ? "good" : "bad"}>
              {rightsReport.verdict} ·{" "}
              {bt("승인 {approved}/{total}", "{approved}/{total} approved")
                .replace("{approved}", String(approvedTicketCount))
                .replace("{total}", String(voiceTickets.length))}
            </div>
          </div>
        </div>

        <div role="tablist" aria-label={bt("검수 예시 7종", "Seven review examples")} className="qa-tablist">
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "compliance"} data-testid="qa-tab-compliance" onClick={() => setActiveTab("compliance")}>
            <ShieldAlert size={15} aria-hidden /> {bt("심의·상표", "Ratings & brands")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "grammar"} data-testid="qa-tab-grammar" onClick={() => setActiveTab("grammar")}>
            <SpellCheck size={15} aria-hidden /> {bt("맞춤법·말투", "Spelling & tone")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "continuity"} data-testid="qa-tab-continuity" onClick={() => setActiveTab("continuity")}>
            <Compass size={15} aria-hidden /> {bt("시선·소품", "Eyelines & props")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "pixel"} data-testid="qa-tab-pixel" onClick={() => setActiveTab("pixel")}>
            <Paintbrush2 size={15} aria-hidden /> {bt("채색 결함", "Coloring defects")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "multilingual"} data-testid="qa-tab-multilingual" onClick={() => setActiveTab("multilingual")}>
            <Globe2 size={15} aria-hidden /> {bt("7개국어", "7 languages")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "rights"} data-testid="qa-tab-rights" onClick={() => setActiveTab("rights")}>
            <ShieldCheck size={15} aria-hidden /> {bt("라이선스", "Licenses")}
          </button>
          <button type="button" role="tab" className="qa-tab" aria-selected={activeTab === "voice"} data-testid="qa-tab-voice" onClick={() => setActiveTab("voice")}>
            <MapPin size={15} aria-hidden /> {bt("피드백 핀", "Feedback pins")}
          </button>
        </div>

        {statusMessage ? (
          <div role="status" aria-live="polite" className="qa-status-banner" data-testid="qa-status-banner">
            {statusMessage}
          </div>
        ) : null}

        <div role="tabpanel">
          {activeTab === "compliance" ? (
            <RegionalComplianceTabView
              region={region}
              rating={rating}
              report={complianceReport}
              patchResult={compliancePatch}
              appliedIds={appliedRemediationIds}
              onSelectRegion={(next) => {
                setRegion(next);
                setAppliedRemediationIds([]);
              }}
              onSelectRating={(next) => {
                setRating(next);
                setAppliedRemediationIds([]);
              }}
              onToggleRemediation={handleToggleRemediation}
              onApplyAllRemediations={handleApplyAllRemediations}
            />
          ) : activeTab === "grammar" ? (
            <GrammarRegisterTabView
              contracts={SAMPLE_SPEECH_CONTRACTS}
              balloons={SAMPLE_DIALOGUE_BALLOONS}
              report={grammarReport}
              appliedBalloonIds={appliedBalloonIds}
              onApplyAllFixes={handleApplyAllGrammarFixes}
            />
          ) : activeTab === "continuity" ? (
            <ContinuityTabView report={continuityReport} />
          ) : activeTab === "pixel" ? (
            <PixelHunterTabView
              grid={pixelGrid}
              report={pixelReport}
              isCleaned={pixelCleaned}
              onRunCleanup={handleRunPixelCleanup}
              onResetSample={handleResetPixelSample}
            />
          ) : activeTab === "multilingual" ? (
            <MultilingualBalloonTabView
              selectedLocale={selectedLocale}
              report={multilingualReport}
              onSelectLocale={setSelectedLocale}
            />
          ) : activeTab === "rights" ? (
            <CommercialRightsGateTabView
              report={rightsReport}
              onSwapAsset={handleSwapAsset}
              onSwapAllSafe={handleSwapAllSafeAssets}
            />
          ) : (
            <VoicePinWipeTabView
              transcriptInput={transcriptInput}
              tickets={voiceTickets}
              activeTicketId={activeTicketId}
              onChangeTranscript={setTranscriptInput}
              onCreatePinFromTranscript={handleCreateVoicePin}
              onSelectTicket={setActiveTicketId}
              onChangeWipe={(ticketId, pct) =>
                handleUpdateTicket(ticketId, (t) => transitionVoicePinApproval(t, { type: "set-wipe", wipePositionPct: pct }))
              }
              onSubmitFix={(ticketId) => {
                handleUpdateTicket(ticketId, (t) =>
                  transitionVoicePinApproval(t, {
                    type: "submit-fix",
                    afterSummaryKo: `${t.cutNumber}컷 ${t.regionLabelKo} 예시 수정본`,
                  }),
                );
                setStatusMessage(
                  bt(
                    "예시 핀을 검토 중으로 바꿔 봤어요. 실제 수정본은 제출하지 않았어요.",
                    "Marked the sample pin as in review. No real revision was submitted.",
                  ),
                );
              }}
              onApproveTicket={(ticketId) => {
                handleUpdateTicket(ticketId, (t) =>
                  transitionVoicePinApproval(t, { type: "approve", reviewerName: "담당 PD" }),
                );
                setStatusMessage(
                  bt(
                    "예시 핀을 승인 상태로 바꿔 봤어요. 실제 결재가 아니에요.",
                    "Marked the sample pin as approved. This isn't a real approval.",
                  ),
                );
              }}
              onRequestRevision={(ticketId) => {
                handleUpdateTicket(ticketId, (t) =>
                  transitionVoicePinApproval(t, {
                    type: "request-revision",
                    reviewerName: "담당 PD",
                    noteKo: "선화 강약 대비를 조금 더 보강해 주세요.",
                  }),
                );
                setStatusMessage(
                  bt(
                    "예시 핀을 재수정 요청 상태로 바꿔 봤어요. 담당자에게 알리지는 않았어요.",
                    "Marked the sample pin as needing another revision. No one was notified.",
                  ),
                );
              }}
            />
          )}
        </div>
      </section>
    </div>
  );
}
