import { ChevronDown, ChevronUp, ClipboardCheck, Copy, Scale, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type {
  AdvisorySpecialistSwapId,
  VoicePresetId,
} from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { buildVersionShareBriefAndVoice } from "../editorial-remix/advisory/version-release-handoff-brief";
import type { ResolvedVersionShare } from "./production-manuscript-version-share-api";

export interface VersionShareBriefVoiceCardProps {
  readonly share: ResolvedVersionShare;
}

const SPECIALIST_OPTIONS: ReadonlyArray<{
  readonly id: AdvisorySpecialistSwapId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "security", labelKo: "공유 보안", labelEn: "Share Security" },
  { id: "legal-ip", labelKo: "IP·저작권", labelEn: "IP & Rights" },
  { id: "editorial-pd", labelKo: "연재 PD", labelEn: "Editorial PD" },
];

const VOICE_OPTIONS: ReadonlyArray<{
  readonly id: VoicePresetId;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "formal-partner", labelKo: "파트너 격식 회신", labelEn: "Formal Reply" },
  { id: "concise-lead", labelKo: "단문 확인 회신", labelEn: "Concise Reply" },
  { id: "warm-creator-note", labelKo: "부드러운 협업", labelEn: "Warm Peer" },
  { id: "custom-sample", labelKo: "내 말투 샘플", labelEn: "My Sample" },
];

export function VersionShareBriefVoiceCard({ share }: VersionShareBriefVoiceCardProps) {
  const bt = useBilingual("VersionShareBriefVoiceCard");
  const activeLocale = useI18n((s) => s.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [specialistSwap, setSpecialistSwap] = useState<AdvisorySpecialistSwapId>("security");
  const [voicePresetId, setVoicePresetId] = useState<VoicePresetId>("formal-partner");
  const [draftCommitment, setDraftCommitment] = useState("");
  const [appliedCommitment, setAppliedCommitment] = useState("");
  const [draftSample, setDraftSample] = useState("");
  const [appliedSample, setAppliedSample] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(
    () =>
      buildVersionShareBriefAndVoice({
        share,
        lang,
        walkIn15m,
        customCommitment: appliedCommitment,
        specialistSwap,
        voicePresetId,
        customVoiceSample: appliedSample,
        privacyMaskEnabled,
      }),
    [
      share,
      lang,
      walkIn15m,
      appliedCommitment,
      specialistSwap,
      voicePresetId,
      appliedSample,
      privacyMaskEnabled,
    ],
  );

  const handleCommitmentKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      setAppliedCommitment(draftCommitment.trim());
    }
  };

  const handleSampleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const trimmed = draftSample.trim();
      setAppliedSample(trimmed);
      if (trimmed.length >= 8) setVoicePresetId("custom-sample");
    }
  };

  const handleCopyBrief = (): void => {
    void copyText(report.briefClipboardText)
      .then((ok) => {
        showFeedback(ok ? bt("30초 공유 버전 브리프를 복사했어요.", "Copied 30s shared version brief.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleCopyReplyMemo = (): void => {
    void copyText(report.calibratedPartnerMemo)
      .then((ok) => {
        showFeedback(ok ? bt("보이스 맞춤 확인 회신 메모를 복사했어요.", "Copied voice-calibrated reply memo.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleSendSeed = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(
      bt(
        "공유 스냅샷 요약을 Fresh Ideas 시드함으로 전송했어요.",
        "Sent shared snapshot summary to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <section
      data-testid="version-share-brief-voice-card"
      aria-label={bt("30초 공유 버전 브리프 및 회신 메모", "30s Shared Version Brief and Reply Memo")}
      className="mt-4 rounded-3xl border border-line bg-card p-5 text-xs text-fg sm:p-6 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="size-4 text-accent" aria-hidden="true" />
          <span className="text-sm font-bold">
            {bt(
              "30초 공유 버전 파악 브리프 · 파트너 확인 회신 메모",
              "30s Shared Version Brief · Partner Reply Memo",
            )}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
              report.againstCount > 0 ? "bg-bad-soft text-bad" : "bg-panel text-fg-2"
            }`}
          >
            {report.voteSummary}
          </span>
        </div>
        <button
          type="button"
          data-testid="version-share-brief-voice-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("브리프·회신 메모 접기", "Hide Brief & Memo")
              : bt("30초 브리프·회신 메모 열기", "Open 30s Brief & Reply")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {SPECIALIST_OPTIONS.map((sp) => {
              const active = specialistSwap === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  data-testid={`version-share-specialist-${sp.id}`}
                  aria-pressed={active}
                  onClick={() => setSpecialistSwap(sp.id)}
                  className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {bt(sp.labelKo, sp.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="version-share-walkin-toggle"
              aria-pressed={walkIn15m}
              onClick={() => setWalkIn15m((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                walkIn15m
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {bt("15분 전 압축", "<15m Walk-In")}
            </button>
            <button
              type="button"
              data-testid="version-share-privacy-toggle"
              aria-pressed={privacyMaskEnabled}
              onClick={() => setPrivacyMaskEnabled((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                privacyMaskEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:text-fg"
              }`}
            >
              {bt("민감정보 마스킹", "Privacy Mask")}
            </button>
          </div>

          <div className="rounded-2xl border border-line bg-panel p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold">
              <span>{report.headerLine}</span>
              <span className="text-fg-2">{report.consensusVerdict}</span>
            </div>
            <div className="grid gap-1.5 text-xs sm:grid-cols-2">
              <div>
                <p className="font-semibold text-accent">[01 Must Do]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustDoItems.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-fg">[02 Must Know]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustKnowItems.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-warn">[03 Watch Out]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.watchOutItems.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-good">[04 Opening Move]</p>
                <p className="text-fg-2">{report.openingMove}</p>
              </div>
            </div>
            <p className="text-xs font-medium text-warn">{report.decisionFlipThreshold}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <input
                type="text"
                data-testid="version-share-commitment-input"
                value={draftCommitment}
                onChange={(e) => setDraftCommitment(e.target.value)}
                onKeyDown={handleCommitmentKeyDown}
                placeholder={bt(
                  "확인한 컷 번호·한 줄 코멘트 추가 (Enter 반영)",
                  "Add reviewed cut note (Enter to apply)",
                )}
                aria-label={bt("버전 확인 한 줄 메모", "Reviewed cut note")}
                className="min-h-11 min-w-[180px] flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="version-share-copy-brief-btn"
                onClick={handleCopyBrief}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("30초 브리프 복사", "Copy 30s Brief")}</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-panel p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {VOICE_OPTIONS.map((vo) => {
                  const active = report.voiceCard.presetId === vo.id;
                  return (
                    <button
                      key={vo.id}
                      type="button"
                      data-testid={`version-share-voice-${vo.id}`}
                      aria-pressed={active}
                      onClick={() => setVoicePresetId(vo.id)}
                      className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:text-fg"
                      }`}
                    >
                      {bt(vo.labelKo, vo.labelEn)}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-fg-3">{report.voiceCard.registerLabel}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="version-share-voice-sample-input"
                value={draftSample}
                onChange={(e) => setDraftSample(e.target.value)}
                onKeyDown={handleSampleKeyDown}
                placeholder={bt(
                  "내 회신 메일·메신저 문장 샘플 입력 (Enter 시 말투 고정)",
                  "Paste your reply sentence sample (Enter to lock voice)",
                )}
                aria-label={bt("회신 메모 내 말투 샘플", "Reply memo voice sample")}
                className="min-h-11 min-w-[180px] flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="version-share-copy-memo-btn"
                onClick={handleCopyReplyMemo}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("회신 메모 윤문 복사", "Copy Reply Memo")}</span>
              </button>
              <button
                type="button"
                data-testid="version-share-seed-btn"
                onClick={handleSendSeed}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>{bt("Fresh Ideas 시드 전송", "Send to Fresh Ideas")}</span>
              </button>
            </div>

            <pre
              data-testid="version-share-memo-preview"
              className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-xl border border-line/70 bg-card p-3 font-sans text-xs leading-5 text-fg"
            >
              {report.calibratedPartnerMemo}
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
    </section>
  );
}
