import { Check, ChevronDown, ChevronUp, ClipboardCheck, Copy, Scale, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import { buildCreativeConsensusPerspectivesAndEnergy } from "../editorial-remix/advisory/division-consensus-advisor";
import type {
  AdvisorySpecialistSwapId,
  EnergyBandwidthState,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import type {
  CreativeReviewConsensusSummary,
  CutDrawOverAnnotationPin,
  DepartmentConsensusVote,
  ReviewerDepartment,
  VersionStackSnapshot,
} from "./production-creative-review-consensus-model";

export interface ProductionConsensusMediationEnergyCardProps {
  readonly pins: readonly CutDrawOverAnnotationPin[];
  readonly votes: readonly DepartmentConsensusVote[];
  readonly selectedVersion: VersionStackSnapshot;
  readonly summary: CreativeReviewConsensusSummary;
  readonly onResolvePin: (pinId: string) => void;
  readonly onApproveDepartment: (department: ReviewerDepartment) => void;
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
  { id: "editorial-pd", labelKo: "총괄 PD", labelEn: "Chief PD" },
  { id: "legal-ip", labelKo: "C2PA·증빙", labelEn: "C2PA Counsel" },
  { id: "security", labelKo: "반출 보안", labelEn: "Release Security" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "formal-partner", labelKo: "합평 공식 결재", labelEn: "Formal Sign-off" },
  { id: "concise-lead", labelKo: "단문 중재", labelEn: "Concise Call" },
  { id: "warm-creator-note", labelKo: "부드러운 조율", labelEn: "Warm Sync" },
  { id: "custom-sample", labelKo: "내 말투 샘플", labelEn: "My Sample" },
];

export function ProductionConsensusMediationEnergyCard(
  props: ProductionConsensusMediationEnergyCardProps,
) {
  const { pins, votes, selectedVersion, summary, onResolvePin, onApproveDepartment } = props;
  const bt = useBilingual("ProductionConsensusMediationEnergyCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("editorial-pd");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("formal-partner");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(
    () =>
      buildCreativeConsensusPerspectivesAndEnergy({
        pins,
        votes,
        selectedVersion,
        summary,
        lang,
        energyState,
        hardDeadlineToday,
        specialistSwap,
        voicePresetId,
        customVoiceSample: appliedSample,
        privacyMaskEnabled,
      }),
    [
      pins,
      votes,
      selectedVersion,
      summary,
      lang,
      energyState,
      hardDeadlineToday,
      specialistSwap,
      voicePresetId,
      appliedSample,
      privacyMaskEnabled,
    ],
  );

  const handleSampleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const trimmed = draftSample.trim();
      setAppliedSample(trimmed);
      if (trimmed.length >= 8) setVoicePresetId("custom-sample");
    }
  };

  const handleRunDoNow = (): void => {
    const act = report.doNowAction;
    if (!act) return;
    if (act.kind === "resolve-pin" && act.targetPinId) {
      onResolvePin(act.targetPinId);
      showFeedback(bt("DO NOW 드로오버 핀을 해결 처리했어요.", "Resolved DO NOW draw-over pin."));
      return;
    }
    if (act.kind === "approve-desk" && act.targetDepartment) {
      onApproveDepartment(act.targetDepartment);
      showFeedback(bt("보류 데스크 결재를 승인 처리했어요.", "Approved holdout department desk."));
    }
  };

  const handleCopyMemo = (): void => {
    void copyText(report.calibratedConsensusMemo)
      .then((ok) => {
        showFeedback(ok ? bt("5대 데스크 합평 중재문을 복사했어요.", "Copied 5-desk mediation memo.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleSendSeed = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(
      bt(
        "합평 중재 포인트를 Fresh Ideas 시드함으로 전송했어요.",
        "Sent consensus mediation brief to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <div
      data-testid="consensus-mediation-energy-card"
      className="mt-3 rounded-xl border border-line bg-panel p-3.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="size-4 text-accent" aria-hidden="true" />
          <span className="font-bold">
            {bt(
              "5인 대립 쟁점 중재 · 에너지 DO NOW 합평 배정",
              "5-Advisor Quorum Mediation · Energy DO NOW Triage",
            )}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
              report.againstCount > 0 ? "bg-warn/15 text-warn" : "bg-card text-fg-2"
            }`}
          >
            {report.voteSummary}
          </span>
        </div>
        <button
          type="button"
          data-testid="consensus-mediation-energy-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("합평 중재 접기", "Hide Mediation")
              : bt("쟁점 중재·DO NOW 열기", "Open Mediation & DO NOW")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ENERGY_BANDS.map((band) => {
              const active = energyState === band.id;
              return (
                <button
                  key={band.id}
                  type="button"
                  data-testid={`consensus-energy-${band.id}`}
                  aria-pressed={active}
                  onClick={() => setEnergyState(band.id)}
                  className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {bt(band.labelKo, band.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="consensus-deadline-toggle"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                hardDeadlineToday
                  ? "border-warn bg-warn text-on-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {bt("반출 마감 긴급 (10분 첫 단계)", "Master Lock Today (10m Starter)")}
            </button>
            {SPECIALIST_SWAPS.map((sp) => {
              const active = specialistSwap === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  data-testid={`consensus-specialist-${sp.id}`}
                  aria-pressed={active}
                  onClick={() => setSpecialistSwap(sp.id)}
                  className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {bt(sp.labelKo, sp.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="consensus-privacy-toggle"
              aria-pressed={privacyMaskEnabled}
              onClick={() => setPrivacyMaskEnabled((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                privacyMaskEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {bt("민감정보 마스킹", "Privacy Mask")}
            </button>
          </div>

          <p className="text-xs text-fg-2">{report.energyCoachingLine}</p>

          {report.doNowAction ? (
            <div
              data-testid="consensus-donow-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-card p-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-bold tabular-nums text-on-accent">
                    DO NOW · {report.doNowAction.estimatedMinutes}m
                  </span>
                  <span className="font-semibold text-fg">{report.doNowAction.title}</span>
                </div>
                <p className="text-xs text-fg-2">{report.doNowAction.microStarterStep}</p>
              </div>
              <button
                type="button"
                data-testid="consensus-donow-run-btn"
                onClick={handleRunDoNow}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span>{bt("DO NOW 즉시 처리", "Resolve DO NOW")}</span>
              </button>
            </div>
          ) : null}

          <div className="rounded-xl border border-line bg-card p-3 space-y-1.5">
            <p className="font-semibold text-fg">{report.consensusVerdict}</p>
            <p className="text-xs text-fg-2 tabular-nums">{report.faultLineRebuttal}</p>
            <p className="text-xs font-medium text-warn tabular-nums">{report.decisionFlipThreshold}</p>
          </div>

          <div className="rounded-xl border border-line bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {VOICE_OPTIONS.map((vo) => {
                const active = report.voiceCard.presetId === vo.id;
                return (
                  <button
                    key={vo.id}
                    type="button"
                    data-testid={`consensus-voice-${vo.id}`}
                    aria-pressed={active}
                    onClick={() => setVoicePresetId(vo.id)}
                    className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-raised text-fg-2 hover:text-fg"
                    }`}
                  >
                    {bt(vo.labelKo, vo.labelEn)}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="consensus-voice-sample-input"
                value={draftSample}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "내 합평 결재·중재 문장 샘플 입력 (Enter 시 말투 고정)",
                  "Paste your sign-off sentence sample (Enter to lock voice)",
                )}
                aria-label={bt("합평 중재 내 말투 샘플", "Quorum mediation voice sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-xl border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="consensus-copy-memo-btn"
                onClick={handleCopyMemo}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("합평 중재문 복사", "Copy Mediation Memo")}</span>
              </button>
              <button
                type="button"
                data-testid="consensus-seed-btn"
                onClick={handleSendSeed}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>{bt("Fresh Ideas 시드 전송", "Send to Fresh Ideas")}</span>
              </button>
            </div>

            <pre
              data-testid="consensus-memo-preview"
              className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl border border-line/70 bg-raised/60 p-2.5 font-sans text-xs leading-5 text-fg"
            >
              {report.calibratedConsensusMemo}
            </pre>

            {feedback ? (
              <p role={feedback.ok ? "status" : "alert"} className={`inline-flex items-center gap-1 text-xs font-medium ${feedback.ok ? "text-good" : "text-bad"}`}>
                <ClipboardCheck className="size-3.5" aria-hidden="true" />
                <span>{feedback.message}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
