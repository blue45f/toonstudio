import { ChevronDown, ChevronUp, ClipboardCheck, Copy, Play, Scale, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import { buildDivisionQueueEnergyAndPerspectives } from "../editorial-remix/advisory/division-consensus-advisor";
import type {
  AdvisorySpecialistSwapId,
  EnergyBandwidthState,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import type { DivisionHandoffQueueEntry } from "./production-division-handoff-queue";

export interface ProductionDivisionEnergyPerspectivesCardProps {
  readonly entries: readonly DivisionHandoffQueueEntry[];
  readonly episodeLabel: string;
  readonly canEdit: boolean;
  readonly disabled?: boolean;
  readonly onRunTaskMove: (taskId: string) => void;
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
  { id: "editorial-pd", labelKo: "연재 PD", labelEn: "Editorial PD" },
  { id: "legal-ip", labelKo: "권리·크레딧", labelEn: "Rights/Credit" },
  { id: "security", labelKo: "입력 무결성", labelEn: "Input Integrity" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "concise-lead", labelKo: "단문 리드", labelEn: "Concise Lead" },
  { id: "warm-creator-note", labelKo: "부드러운 협업", labelEn: "Warm Peer" },
  { id: "formal-partner", labelKo: "파트너 격식", labelEn: "Formal Partner" },
  { id: "custom-sample", labelKo: "내 말투 샘플", labelEn: "My Sample" },
];

export function ProductionDivisionEnergyPerspectivesCard(
  props: ProductionDivisionEnergyPerspectivesCardProps,
) {
  const { entries, episodeLabel, canEdit, disabled = false, onRunTaskMove } = props;
  const bt = useBilingual("ProductionDivisionEnergyPerspectivesCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("editorial-pd");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("concise-lead");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(() => {
    if (!expanded) return null;
    return buildDivisionQueueEnergyAndPerspectives({
      entries,
      episodeLabel,
      lang,
      energyState,
      hardDeadlineToday,
      specialistSwap,
      voicePresetId,
      customVoiceSample: appliedSample,
      privacyMaskEnabled,
    });
  }, [
    expanded,
    entries,
    episodeLabel,
    lang,
    energyState,
    hardDeadlineToday,
    specialistSwap,
    voicePresetId,
    appliedSample,
    privacyMaskEnabled,
  ]);

  const handleSampleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const trimmed = draftSample.trim();
      setAppliedSample(trimmed);
      if (trimmed.length >= 8) setVoicePresetId("custom-sample");
    }
  };

  const handleCopyMemo = (): void => {
    if (!report) return;
    void copyText(report.calibratedHandoffMemo)
      .then((ok) => {
        showFeedback(ok ? bt("분업 중재 메모를 복사했어요.", "Copied division mediation memo.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleSendSeed = (): void => {
    if (!report) return;
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(
      bt(
        "분업 인계 중재 요약을 Fresh Ideas 시드함으로 전송했어요.",
        "Sent division handoff summary to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <div
      data-testid="division-energy-perspectives-card"
      className="rounded-2xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="size-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt(
              "5인 분업 병목 중재 · 에너지 맞춤 DO NOW 배정",
              "5-Advisor Handoff Mediation · Energy DO NOW Triage",
            )}
          </span>
        </div>
        <button
          type="button"
          data-testid="division-energy-perspectives-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("중재·DO NOW 접기", "Hide Mediation")
              : bt("5인 중재·DO NOW 열기", "Open Mediation & DO NOW")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded && report ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ENERGY_BANDS.map((band) => {
              const active = energyState === band.id;
              return (
                <button
                  key={band.id}
                  type="button"
                  data-testid={`division-energy-${band.id}`}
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
              data-testid="division-deadline-toggle"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                hardDeadlineToday
                  ? "border-warn bg-warn text-on-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {bt("오늘 마감 긴급 (10분 첫 단계)", "Deadline Today (10m Starter)")}
            </button>
            {SPECIALIST_SWAPS.map((sp) => {
              const active = specialistSwap === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  data-testid={`division-specialist-${sp.id}`}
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
              data-testid="division-privacy-toggle"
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
              data-testid="division-donow-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-card p-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-bold tabular-nums text-on-accent">
                    DO NOW · {report.doNowAction.estimatedMinutes}m
                  </span>
                  <span className="font-semibold text-fg">{report.doNowAction.taskTitle}</span>
                </div>
                <p className="text-xs text-fg-2">{report.doNowAction.microStarterStep}</p>
              </div>
              {report.doNowAction.hasTransitionTarget ? (
                <button
                  type="button"
                  data-testid="division-donow-run-btn"
                  disabled={!canEdit || disabled}
                  onClick={() => onRunTaskMove(report.doNowAction!.taskId)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
                >
                  <Play className="size-3.5" aria-hidden="true" />
                  <span>{bt("DO NOW 인계 실행", "Run DO NOW Move")}</span>
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-xl border border-line bg-card p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
              <span>{report.consensusVerdict}</span>
              <span className="text-xs text-accent tabular-nums">{report.voteSummary}</span>
            </div>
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
                    data-testid={`division-voice-${vo.id}`}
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
                data-testid="division-voice-sample-input"
                value={draftSample}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "내 인계 조율 문장 샘플 입력 (Enter 시 말투 고정)",
                  "Paste your coordination sample (Enter to lock voice)",
                )}
                aria-label={bt("분업 중재 내 말투 샘플", "Division mediation voice sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-xl border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="division-copy-memo-btn"
                onClick={handleCopyMemo}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("중재 메모 복사", "Copy Memo")}</span>
              </button>
              <button
                type="button"
                data-testid="division-seed-btn"
                onClick={handleSendSeed}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>{bt("Fresh Ideas 시드 전송", "Send to Fresh Ideas")}</span>
              </button>
            </div>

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
