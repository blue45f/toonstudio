import { ChevronDown, ChevronUp, ClipboardCheck, Copy, Scale, Send, Wand2 } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type {
  AdvisorySpecialistSwapId,
  VoicePresetId,
} from "./fresh-ideas-skill-chaining-engine";
import {
  publishPaceHandoffToFreshIdeas,
  type PaceToFreshIdeasHandoffPacket,
} from "./fresh-ideas-spark-pace-bridge";
import type { SerializationPaceState, SerializationPaceSummary } from "./serialization-pace-model";
import { evaluatePaceBoardAdvisoryAndVoice } from "./studio-pace-review-perspectives-voice";

export interface CreatorPacePerspectivesVoiceCardProps {
  readonly state: SerializationPaceState;
  readonly summary: SerializationPaceSummary;
  readonly onApplyAdjustment: (next: {
    readonly targetCuts: number;
    readonly daysRemaining: number;
  }) => void;
  readonly onSendToFreshIdeas?: ((packet: PaceToFreshIdeasHandoffPacket) => void) | undefined;
}

const SPECIALIST_SWAPS: ReadonlyArray<{
  readonly id: AdvisorySpecialistSwapId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "none", labelKo: "연출 감독", labelEn: "Art Director" },
  { id: "editorial-pd", labelKo: "연재 PD", labelEn: "Serial PD" },
  { id: "legal-ip", labelKo: "계약·IP", labelEn: "Contract/IP" },
  { id: "security", labelKo: "원고 보안", labelEn: "Security" },
];

const VOICE_PRESETS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "concise-lead", labelKo: "단문 리드", labelEn: "Concise Lead" },
  { id: "warm-creator-note", labelKo: "작가의 말", labelEn: "Creator Note" },
  { id: "formal-partner", labelKo: "편집부 격식", labelEn: "Formal Partner" },
  { id: "custom-sample", labelKo: "내 문체 샘플", labelEn: "My Sample" },
];

export function CreatorPacePerspectivesVoiceCard(
  props: CreatorPacePerspectivesVoiceCardProps,
) {
  const { state, summary, onApplyAdjustment, onSendToFreshIdeas } = props;
  const bt = useBilingual("CreatorPacePerspectivesVoiceCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("ko") ? "ko" : "en";

  const [expanded, setExpanded] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("editorial-pd");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("concise-lead");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const report = useMemo(
    () =>
      evaluatePaceBoardAdvisoryAndVoice({
        state,
        summary,
        lang,
        specialistSwap,
        voicePresetId,
        customVoiceSample: appliedSample,
        privacyMaskEnabled,
      }),
    [state, summary, lang, specialistSwap, voicePresetId, appliedSample, privacyMaskEnabled],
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

  const handleCopyMemo = (): void => {
    void copyText(report.calibratedMemoText)
      .then((ok) => {
        if (ok) {
          setFeedback(
            bt("보이스 카드 윤문 공지를 복사했어요.", "Copied voice-calibrated pace update."),
          );
        }
      })
      .catch(() => undefined);
  };

  const handleSendSeed = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    onSendToFreshIdeas?.(report.freshIdeasPaceSeed);
    setFeedback(
      bt(
        "5인 자문 결정과 윤문 초안을 Fresh Ideas 시드함으로 보냈어요.",
        "Sent 5-advisor verdict & voice draft to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <div
      data-testid="pace-perspectives-voice-card"
      className="mt-3 rounded-xl border border-line bg-raised/50 p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Scale size={15} className="text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt(
              "5인 다각도 의사결정 자문 · 내 말투 공지 윤문",
              "5-Advisor Pace Verdict · Voice-Matched Update",
            )}
          </span>
          <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-fg-2 tabular-nums">
            {report.voteSummary}
          </span>
        </div>
        <button
          type="button"
          data-testid="pace-perspectives-voice-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("자문·윤문 접기", "Hide Panel")
              : bt("5인 자문·말투 윤문 열기", "Open 5-Advisor & Voice")}
          </span>
          {expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("교체 자문 선택", "Specialist advisor swap")}>
              {SPECIALIST_SWAPS.map((item) => {
                const active = specialistSwap === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`pace-advisor-swap-${item.id}`}
                    aria-pressed={active}
                    onClick={() => setSpecialistSwap(item.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
                    }`}
                  >
                    {bt(item.labelKo, item.labelEn)}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="pace-advisor-apply-btn"
              onClick={() => {
                onApplyAdjustment({
                  targetCuts: report.recommendedAdjustment.nextTargetCuts,
                  daysRemaining: report.recommendedAdjustment.nextDaysRemaining,
                });
                setFeedback(
                  bt("자문단 권장 분량·마감 버퍼를 보드에 반영했어요.", "Applied advisor scope & buffer to board."),
                );
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
            >
              <Wand2 size={13} aria-hidden="true" />
              <span>{report.recommendedAdjustment.actionLabel}</span>
            </button>
          </div>

          <div className="rounded-lg border border-line bg-card p-2.5 space-y-1.5">
            <p className="font-semibold text-fg">{report.consensusVerdict}</p>
            <p className="text-[11px] text-fg-2">{report.faultLineRebuttal}</p>
            <p className="text-[11px] font-medium text-warn" data-testid="pace-flip-threshold">
              {report.decisionFlipThreshold}
            </p>
            <ul className="grid gap-1.5 pt-1 sm:grid-cols-2">
              {report.advisors.map((adv) => (
                <li key={adv.slotIndex} className="rounded border border-line/70 bg-raised/50 p-2 text-[11px]">
                  <div className="flex items-center justify-between gap-1 font-semibold">
                    <span>{adv.slotIndex} · {adv.roleLabel}</span>
                    <span className="text-accent">{adv.stanceLabel}</span>
                  </div>
                  <p className="mt-0.5 text-fg-2">{adv.rationale}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-line bg-card p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("보이스 프리셋", "Voice preset")}>
                {VOICE_PRESETS.map((preset) => {
                  const active = report.voiceCard.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`pace-voice-preset-${preset.id}`}
                      aria-pressed={active}
                      onClick={() => setVoicePresetId(preset.id)}
                      className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-raised text-fg-2 hover:text-fg"
                      }`}
                    >
                      {bt(preset.labelKo, preset.labelEn)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-testid="pace-voice-privacy-toggle"
                  aria-pressed={privacyMaskEnabled}
                  onClick={() => setPrivacyMaskEnabled((v) => !v)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                    privacyMaskEnabled
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-raised text-fg-2 hover:text-fg"
                  }`}
                >
                  {bt("민감정보 마스킹", "Privacy Mask")}
                </button>
              </div>
              <span className="text-[11px] text-fg-3">
                {report.voiceCard.registerLabel} · {report.voiceCard.cadenceLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="pace-voice-sample-input"
                value={draftSample}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "평소 쓰는 공지·메모 문장 붙여넣기 (8자 이상 Enter 시 내 말투 반영)",
                  "Paste your writing sample (>=8 chars + Enter to lock voice)",
                )}
                aria-label={bt("내 말투 샘플 입력", "Personal writing sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="pace-voice-sample-apply"
                onClick={() => {
                  const trimmed = draftSample.trim();
                  setAppliedSample(trimmed);
                  if (trimmed.length >= 8) setVoicePresetId("custom-sample");
                }}
                className="min-h-11 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                {bt("말투 학습", "Lock Voice")}
              </button>
            </div>

            <pre
              data-testid="pace-voice-preview"
              className="whitespace-pre-wrap rounded-lg border border-line/70 bg-raised/60 p-2.5 font-sans text-[11px] leading-5 text-fg"
            >
              {report.calibratedMemoText}
            </pre>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="pace-voice-copy-btn"
                onClick={handleCopyMemo}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy size={13} aria-hidden="true" />
                <span>{bt("윤문 공지 복사", "Copy Voice Update")}</span>
              </button>
              <button
                type="button"
                data-testid="pace-voice-seed-btn"
                onClick={handleSendSeed}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <Send size={13} aria-hidden="true" />
                <span>{bt("자문·초안 Fresh Ideas 전송", "Send to Fresh Ideas")}</span>
              </button>
            </div>

            {feedback ? (
              <p role="status" className="inline-flex items-center gap-1 text-[11px] font-medium text-good">
                <ClipboardCheck size={13} aria-hidden="true" />
                <span>{feedback}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
