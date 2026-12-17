import { Check, ChevronDown, ChevronUp, ClipboardCheck, Copy, Scale, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type {
  AdvisorySpecialistSwapId,
  EnergyBandwidthState,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { buildOutsourcingSettlementPerspectivesAndVoice } from "../editorial-remix/advisory/layer-settlement-advisor";
import type {
  DivisionOutsourcingOrder,
  DivisionSettlementLedgerSummary,
} from "./production-outsourcing-settlement-guard-model";

export interface ProductionSettlementGuardPerspectivesCardProps {
  readonly orders: readonly DivisionOutsourcingOrder[];
  readonly summary: DivisionSettlementLedgerSummary;
  readonly onSettleOrderEscrow: (orderId: string) => void;
}

const ENERGY_BANDS: ReadonlyArray<{
  readonly id: EnergyBandwidthState;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "sharp", labelKo: "몰입 여유", labelEn: "Sharp" },
  { id: "steady", labelKo: "안정 리듬", labelEn: "Steady" },
  { id: "fried", labelKo: "방전 직전", labelEn: "Fried" },
];

const SPECIALIST_SWAPS: ReadonlyArray<{
  readonly id: AdvisorySpecialistSwapId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "editorial-pd", labelKo: "제작 PD", labelEn: "Line PD" },
  { id: "legal-ip", labelKo: "계약·세무", labelEn: "Tax Counsel" },
  { id: "security", labelKo: "에스크로 통제", labelEn: "Escrow Audit" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "formal-partner", labelKo: "파트너 정중체", labelEn: "Formal Partner" },
  { id: "concise-lead", labelKo: "간결한 리드", labelEn: "Concise Lead" },
  { id: "warm-creator-note", labelKo: "따뜻한 동료", labelEn: "Warm Peer" },
];

export function ProductionSettlementGuardPerspectivesCard(
  props: ProductionSettlementGuardPerspectivesCardProps,
) {
  const { orders, summary, onSettleOrderEscrow } = props;
  const bt = useBilingual("ProductionSettlementGuardPerspectivesCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("legal-ip");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("formal-partner");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(() => {
    if (!expanded) return null;
    return buildOutsourcingSettlementPerspectivesAndVoice({
      orders,
      summary,
      energyState,
      hardDeadlineToday,
      walkIn15m,
      specialistSwap,
      voicePresetId,
      customVoiceSample: appliedSample,
      privacyMaskEnabled,
      lang,
    });
  }, [
    expanded,
    orders,
    summary,
    energyState,
    hardDeadlineToday,
    walkIn15m,
    specialistSwap,
    voicePresetId,
    appliedSample,
    privacyMaskEnabled,
    lang,
  ]);

  const handleSampleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") {
      e.preventDefault();
      setAppliedSample(draftSample.trim());
    }
  };

  const handleCopyBrief = async () => {
    if (!report) return;
    const ok = await copyText(report.briefClipboardText);
    showFeedback(ok ? bt("30초 정산 브리프를 복사했어요.", "Copied 30s settlement brief.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
  };

  const handleCopyMemo = async () => {
    if (!report) return;
    const ok = await copyText(report.calibratedSettlementMemo);
    showFeedback(ok ? bt("파트너 정산 안내 메모를 복사했어요.", "Copied partner settlement memo.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
  };

  const handleSendToFreshIdeas = () => {
    if (!report) return;
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(bt("Fresh Ideas 시드로 전송했어요.", "Sent seed packet to Fresh Ideas."));
  };

  return (
    <div
      data-testid="settlement-guard-perspectives-card"
      className="mt-4 rounded-xl border border-line bg-panel p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <p className="text-xs font-bold text-fg">
              {bt(
                "30초 정산 브리프 · 5인 수정할증·세무 검증 · 파트너 안내 메모",
                "30s Settlement Brief · 5-Advisor Scope & Tax Check · Partner Memo",
              )}
            </p>
            <p className="text-[0.6875rem] text-fg-3">
              {bt(
                `정산 ${summary.settledOrderCount}/${summary.totalOrders} 완료 · 초과 수정 가드 ${summary.scopeCreepOrderCount}건`,
                `${summary.settledOrderCount}/${summary.totalOrders} settled · ${summary.scopeCreepOrderCount} surcharge guard(s)`,
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="settlement-guard-perspectives-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg transition-colors hover:bg-panel"
        >
          {expanded
            ? bt("정산 검증·메모 접기", "Hide Check & Memo")
            : bt("30초 정산 브리프·5인 검증 열기", "Open 30s Settlement Check & Memo")}
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded && report ? (
        <div className="mt-3.5 space-y-3.5 border-t border-line pt-3.5 text-xs">
          {/* Controls Row */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1" role="group" aria-label={bt("에너지 대역", "Energy bandwidth")}>
              {ENERGY_BANDS.map((band) => (
                <button
                  key={band.id}
                  type="button"
                  aria-pressed={energyState === band.id}
                  onClick={() => setEnergyState(band.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    energyState === band.id
                      ? "border-accent bg-accent/15 text-fg"
                      : "border-line bg-raised text-fg-2 hover:bg-panel"
                  }`}
                >
                  {bt(band.labelKo, band.labelEn)}
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                hardDeadlineToday
                  ? "border-warn bg-warn/15 text-fg"
                  : "border-line bg-raised text-fg-2 hover:bg-panel"
              }`}
            >
              {bt("당일 마감 10분 착수", "Today Deadline 10m")}
            </button>

            <button
              type="button"
              aria-pressed={walkIn15m}
              onClick={() => setWalkIn15m((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                walkIn15m
                  ? "border-accent bg-accent/15 text-fg"
                  : "border-line bg-raised text-fg-2 hover:bg-panel"
              }`}
            >
              {bt("15분 전 초압축", "<15m Walk-In")}
            </button>

            <div className="flex flex-wrap gap-1" role="group" aria-label={bt("전문 자문 교체", "Specialist advisor swap")}>
              {SPECIALIST_SWAPS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  aria-pressed={specialistSwap === sp.id}
                  onClick={() => setSpecialistSwap(sp.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    specialistSwap === sp.id
                      ? "border-accent bg-accent/15 text-fg"
                      : "border-line bg-raised text-fg-2 hover:bg-panel"
                  }`}
                >
                  {bt(sp.labelKo, sp.labelEn)}
                </button>
              ))}
            </div>
          </div>

          {/* 30s Settlement Brief */}
          <div className="rounded-xl border border-line bg-raised p-3">
            <p className="font-bold text-fg">{report.headerLine}</p>
            <p className="mt-1 text-fg-2">{report.glanceCard.contextAndGoal}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-panel p-2.5">
                <p className="font-semibold text-fg">{bt("01 우선 정산", "01 Must Do")}</p>
                <ul className="mt-1 space-y-1 text-fg-2">
                  {report.mustDoItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-line bg-panel p-2.5">
                <p className="font-semibold text-fg">{bt("02 원천세·부가세", "02 Must Know")}</p>
                <ul className="mt-1 space-y-1 text-fg-2">
                  {report.mustKnowItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-line bg-panel p-2.5">
                <p className="font-semibold text-fg">{bt("03 분쟁 방지 가드", "03 Watch Out")}</p>
                <ul className="mt-1 space-y-1 text-fg-2">
                  {report.watchOutItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="mt-2 text-fg-2">
              <span className="font-semibold text-fg">{bt("04 첫마디: ", "04 Opening: ")}</span>
              {report.openingMove}
            </p>
          </div>

          {/* DO NOW Escrow Action */}
          <div className="rounded-xl border border-line bg-raised p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-fg">
                  {report.doNowAction
                    ? bt(`DO NOW · ${report.doNowAction.stageLabel}`, `DO NOW · ${report.doNowAction.stageLabel}`)
                    : bt("DO NOW · 전 발주 에스크로 마감 완료", "DO NOW · All Escrow Orders Settled")}
                </p>
                <p className="mt-0.5 text-fg-2">
                  {report.doNowAction ? report.doNowAction.microStarterStep : report.energyCoachingLine}
                </p>
              </div>
              {report.doNowAction ? (
                <button
                  type="button"
                  data-testid="settlement-guard-donow-btn"
                  onClick={() => {
                    onSettleOrderEscrow(report.doNowAction!.orderId);
                    showFeedback(
                      bt(
                        `${report.doNowAction!.orderCode} 발주건을 정산 완료로 확정했어요.`,
                        `Marked ${report.doNowAction!.orderCode} as settled.`,
                      ),
                    );
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast transition-colors hover:opacity-95"
                >
                  <ClipboardCheck className="size-3.5" aria-hidden="true" />
                  {bt("DO NOW 우선 발주 정산 확정", "Settle Priority Order Now")}
                </button>
              ) : null}
            </div>
          </div>

          {/* 5-Advisor Risk Validation */}
          <div className="rounded-xl border border-line bg-raised p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-fg">{report.consensusVerdict}</p>
              <span className="text-fg-3">{report.voteSummary}</span>
            </div>
            <p className="mt-1 text-fg-2">{report.faultLineRebuttal}</p>
            <p className="mt-1 text-fg-3">{report.decisionFlipThreshold}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {report.advisors.map((adv) => (
                <div key={adv.slotIndex} className="rounded-lg border border-line bg-panel p-2">
                  <p className="font-semibold text-fg">
                    {adv.slotIndex} {adv.roleLabel} · {adv.stanceLabel}
                  </p>
                  <p className="mt-1 text-fg-2">{adv.rationale}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Partner Settlement Voice Memo */}
          <div className="rounded-xl border border-line bg-raised p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1" role="group" aria-label={bt("보이스 프리셋", "Voice preset")}>
                {VOICE_OPTIONS.map((vp) => (
                  <button
                    key={vp.id}
                    type="button"
                    aria-pressed={voicePresetId === vp.id}
                    onClick={() => setVoicePresetId(vp.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                      voicePresetId === vp.id
                        ? "border-accent bg-accent/15 text-fg"
                        : "border-line bg-panel text-fg-2 hover:bg-raised"
                    }`}
                  >
                    {bt(vp.labelKo, vp.labelEn)}
                  </button>
                ))}
              </div>

              <button
                type="button"
                aria-pressed={privacyMaskEnabled}
                onClick={() => setPrivacyMaskEnabled((v) => !v)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  privacyMaskEnabled
                    ? "border-good bg-good/15 text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                }`}
              >
                {bt("발주코드·실명 마스킹", "Mask Order & PII")}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                data-testid="settlement-voice-sample-input"
                value={draftSample}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "파트너에게 자주 쓰는 정산 안내 문장 입력 후 Enter (한글 조합 보호)",
                  "Paste a partner note sample and press Enter",
                )}
                className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-3 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <button
                type="button"
                onClick={() => setAppliedSample(draftSample.trim())}
                className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised"
              >
                {bt("말투 반영", "Apply Voice")}
              </button>
            </div>

            <pre
              data-testid="settlement-calibrated-memo"
              className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-line bg-panel p-2.5 font-sans text-xs text-fg"
            >
              {report.calibratedSettlementMemo}
            </pre>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyBrief()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                {bt("30초 정산 브리프 복사", "Copy 30s Brief")}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyMemo()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised"
              >
                <Check className="size-3.5" aria-hidden="true" />
                {bt("파트너 정산 메모 복사", "Copy Partner Memo")}
              </button>
              <button
                type="button"
                data-testid="settlement-guard-seed-btn"
                onClick={handleSendToFreshIdeas}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-accent transition-colors hover:bg-raised"
              >
                <Send className="size-3.5" aria-hidden="true" />
                {bt("Fresh Ideas 시드로 보내기", "Send Seed to Fresh Ideas")}
              </button>
              {feedback ? <span role={feedback.ok ? "status" : "alert"} className={`text-xs ${feedback.ok ? "text-good" : "font-semibold text-bad"}`}>{feedback.message}</span> : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
