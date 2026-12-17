import { ChevronDown, ChevronUp, ClipboardCheck, Copy, Scale, Wand2 } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type {
  AdvisorySpecialistSwapId,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { evaluateReviewHandoffAdvisoryAndVoice } from "../editorial-remix/advisory/pace-review-advisor";

export interface ProductionReviewAdvisorVoiceCardProps {
  readonly mode: "internal-request" | "external-share";
  readonly episodeOrSubmissionLabel: string;
  readonly reviewerLabel: string;
  readonly laneOrPermissionLabel: string;
  readonly checkpointLabels?: readonly string[];
  readonly dueOrExpiryDays: number;
  readonly allowDownload?: boolean;
  readonly shareUrl?: string | null;
  readonly rawMemo?: string;
  readonly disabled?: boolean;
  readonly onApplyMemo?: ((calibratedMemo: string) => void) | undefined;
}

const SPECIALIST_OPTIONS: ReadonlyArray<{
  readonly id: AdvisorySpecialistSwapId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "editorial-pd", labelKo: "연재 PD", labelEn: "Editorial PD" },
  { id: "security", labelKo: "보안·유출 감사", labelEn: "Security Guard" },
  { id: "legal-ip", labelKo: "IP·저작권", labelEn: "IP & Rights" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "concise-lead", labelKo: "단문 리드", labelEn: "Concise Lead" },
  { id: "formal-partner", labelKo: "외부 파트너 격식", labelEn: "Formal Partner" },
  { id: "warm-creator-note", labelKo: "부드러운 협업", labelEn: "Warm Peer" },
  { id: "custom-sample", labelKo: "내 말투 샘플", labelEn: "My Sample" },
];

export function ProductionReviewAdvisorVoiceCard(
  props: ProductionReviewAdvisorVoiceCardProps,
) {
  const {
    mode,
    episodeOrSubmissionLabel,
    reviewerLabel,
    laneOrPermissionLabel,
    checkpointLabels = [],
    dueOrExpiryDays,
    allowDownload = false,
    shareUrl = null,
    rawMemo = "",
    disabled = false,
    onApplyMemo,
  } = props;
  const bt = useBilingual("ProductionReviewAdvisorVoiceCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("ko") ? "ko" : "en";

  const [expanded, setExpanded] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>(
    mode === "external-share" ? "security" : "editorial-pd",
  );
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>(
    mode === "external-share" ? "formal-partner" : "concise-lead",
  );
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(
    () =>
      evaluateReviewHandoffAdvisoryAndVoice({
        mode,
        episodeOrSubmissionLabel,
        reviewerLabel,
        laneOrPermissionLabel,
        checkpointLabels,
        dueOrExpiryDays,
        allowDownload,
        shareUrl,
        rawMemo,
        lang,
        specialistSwap,
        voicePresetId,
        customVoiceSample: appliedSample,
        privacyMaskEnabled,
      }),
    [
      mode,
      episodeOrSubmissionLabel,
      reviewerLabel,
      laneOrPermissionLabel,
      checkpointLabels,
      dueOrExpiryDays,
      allowDownload,
      shareUrl,
      rawMemo,
      lang,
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
      event.stopPropagation();
      const trimmed = draftSample.trim();
      setAppliedSample(trimmed);
      if (trimmed.length >= 8) setVoicePresetId("custom-sample");
    }
  };

  const handleCopyPolishedMemo = (): void => {
    void copyText(report.calibratedMemoText)
      .then((ok) => {
        showFeedback(ok ? bt("보이스 카드 윤문 전달 메모를 복사했어요.", "Copied voice-calibrated review memo.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  return (
    <div
      data-testid={`review-advisor-voice-card-${mode}`}
      className="rounded-xl border border-line bg-raised/60 p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="size-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt(
              "5인 검수 자문 · 내 말투 전달 메모 윤문",
              "5-Advisor Review Check · Voice Memo Polisher",
            )}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              report.againstCount > 0 ? "bg-bad-soft text-bad" : "bg-card text-fg-2"
            }`}
          >
            {report.voteSummary}
          </span>
        </div>
        <button
          type="button"
          data-testid={`review-advisor-voice-toggle-${mode}`}
          aria-expanded={expanded}
          disabled={disabled}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
        >
          <span>
            {expanded
              ? bt("자문·윤문 접기", "Hide Advisor")
              : bt("전달 자문·말투 윤문 열기", "Open Advisor & Voice")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {SPECIALIST_OPTIONS.map((opt) => {
              const active = specialistSwap === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`review-advisor-swap-${opt.id}`}
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => setSpecialistSwap(opt.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                    active
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
                  }`}
                >
                  {bt(opt.labelKo, opt.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid={`review-voice-privacy-${mode}`}
              aria-pressed={privacyMaskEnabled}
              disabled={disabled}
              onClick={() => setPrivacyMaskEnabled((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                privacyMaskEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {bt("민감정보 마스킹", "Privacy Mask")}
            </button>
          </div>

          <div className="rounded-lg border border-line bg-card p-2.5 space-y-1">
            <p className="font-semibold text-fg">{report.consensusVerdict}</p>
            <p className="text-xs text-fg-2">{report.keyGuardrail}</p>
            <p className="text-xs font-medium text-warn">{report.decisionFlipThreshold}</p>
          </div>

          <div className="rounded-lg border border-line bg-card p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {VOICE_OPTIONS.map((vOpt) => {
                  const active = report.voiceCard.presetId === vOpt.id;
                  return (
                    <button
                      key={vOpt.id}
                      type="button"
                      data-testid={`review-voice-preset-${vOpt.id}`}
                      aria-pressed={active}
                      disabled={disabled}
                      onClick={() => setVoicePresetId(vOpt.id)}
                      className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-raised text-fg-2 hover:text-fg"
                      }`}
                    >
                      {bt(vOpt.labelKo, vOpt.labelEn)}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-fg-3">
                {report.voiceCard.registerLabel} · {report.voiceCard.cadenceLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid={`review-voice-sample-${mode}`}
                value={draftSample}
                disabled={disabled}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "내 평소 메신저·메일 문장 샘플 입력 (Enter 시 말투 고정)",
                  "Paste a sample sentence (Enter to lock your voice)",
                )}
                aria-label={bt("전달 메모 내 말투 샘플", "Review memo voice sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid={`review-voice-sample-apply-${mode}`}
                disabled={disabled}
                onClick={() => {
                  const trimmed = draftSample.trim();
                  setAppliedSample(trimmed);
                  if (trimmed.length >= 8) setVoicePresetId("custom-sample");
                }}
                className="min-h-11 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
              >
                {bt("말투 학습", "Lock Voice")}
              </button>
            </div>

            <pre
              data-testid={`review-voice-preview-${mode}`}
              className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg border border-line/70 bg-raised/60 p-2.5 font-sans text-xs leading-5 text-fg"
            >
              {report.calibratedMemoText}
            </pre>

            <div className="flex flex-wrap items-center gap-1.5">
              {onApplyMemo ? (
                <button
                  type="button"
                  data-testid="review-voice-apply-note-btn"
                  disabled={disabled}
                  onClick={() => {
                    onApplyMemo(report.calibratedMemoText);
                    showFeedback(
                      bt("윤문된 전달 메모를 요청란에 반영했어요.", "Applied calibrated memo to note field."),
                    );
                  }}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover disabled:opacity-50"
                >
                  <Wand2 className="size-3.5" aria-hidden="true" />
                  <span>{bt("요청 메모란에 반영", "Apply to Note Field")}</span>
                </button>
              ) : null}
              <button
                type="button"
                data-testid={`review-voice-copy-${mode}`}
                disabled={disabled}
                onClick={handleCopyPolishedMemo}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("전달 메모 윤문 복사", "Copy Polished Memo")}</span>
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
