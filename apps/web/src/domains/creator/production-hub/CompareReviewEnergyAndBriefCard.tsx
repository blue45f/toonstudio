import { BatteryCharging, ChevronDown, ChevronUp, ClipboardCheck, Copy, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { copyText } from "@/shared/lib/copy-text";

import type { EnergyBandwidthState } from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import {
  buildCompareReviewEnergyAndBrief,
  type CompareReviewTriagedAction,
} from "../editorial-remix/advisory/handoff-comparison-brief";
import type { StudioCommentActor, StudioCommentsDocument } from "../review/comments";
import type { CompareSession } from "./compare-review-model";

export interface CompareReviewEnergyAndBriefCardProps {
  readonly episodeId: string;
  readonly session: CompareSession;
  readonly comments: StudioCommentsDocument;
  readonly currentActor: StudioCommentActor;
  readonly canEdit: boolean;
  readonly onEnablePinMode: () => void;
  readonly onAlignFirstTwoPoolItems: () => void;
  readonly onCreateSnapshot?: (() => void) | undefined;
}

const ENERGY_OPTIONS: ReadonlyArray<{
  readonly id: EnergyBandwidthState;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "sharp", labelKo: "몰입 여유", labelEn: "Sharp" },
  { id: "steady", labelKo: "안정 리듬", labelEn: "Steady" },
  { id: "fried", labelKo: "방전 직전", labelEn: "Fried" },
];

export function CompareReviewEnergyAndBriefCard(props: CompareReviewEnergyAndBriefCardProps) {
  const {
    episodeId,
    session,
    comments,
    currentActor,
    canEdit,
    onEnablePinMode,
    onAlignFirstTwoPoolItems,
    onCreateSnapshot,
  } = props;
  const bt = useBilingual("CompareReviewEnergyBrief");
  const activeLocale = useI18n((state) => state.lang);
  const lang = activeLocale.toLowerCase().startsWith("en") ? "en" : "ko";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [draftCommitment, setDraftCommitment] = useState("");
  const [appliedCommitment, setAppliedCommitment] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; ok: boolean } | null>(null);
  const showFeedback = (message: string, ok = true) => setFeedback({ message, ok });

  const report = useMemo(
    () =>
      buildCompareReviewEnergyAndBrief({
        episodeId,
        session,
        comments,
        currentActor,
        lang,
        energyState,
        hardDeadlineToday,
        walkIn15m,
        customCommitment: appliedCommitment,
        privacyMaskEnabled,
      }),
    [
      episodeId,
      session,
      comments,
      currentActor,
      lang,
      energyState,
      hardDeadlineToday,
      walkIn15m,
      appliedCommitment,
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

  const executeDoNow = (action: CompareReviewTriagedAction): void => {
    if (action.kind === "align-panes") {
      onAlignFirstTwoPoolItems();
      showFeedback(bt("상위 2개 비교 소스를 좌우 비교 창에 배치했어요.", "Loaded top two pool sources into side-by-side panes."));
      return;
    }
    if (action.kind === "pin-snapshot" && onCreateSnapshot && canEdit) {
      onCreateSnapshot();
      showFeedback(bt("외부 검수용 고정본을 생성했어요.", "Created pinned comparison snapshot."));
      return;
    }
    onEnablePinMode();
    showFeedback(bt("비교 핀 점검 모드를 활성화했어요.", "Enabled comparison pin inspection mode."));
  };

  const handleCopyBrief = (): void => {
    void copyText(report.clipboardText)
      .then((ok) => {
        showFeedback(ok ? bt("30초 비교 검수 브리프를 복사했어요.", "Copied 30s compare review brief.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleSendToFreshIdeas = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(
      bt(
        "비교 검수 브리프를 Fresh Ideas 시드함으로 전송했어요.",
        "Sent compare review brief to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <section
      data-testid="crv-energy-brief-card"
      aria-label={bt("비교 검수 에너지 배정 및 30초 브리프", "Compare Review Energy Triage and 30s Brief")}
      className="rounded-xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BatteryCharging className="size-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt("에너지 맞춤 배정 · 30초 비교 검수 브리프", "Energy Triage · 30s Compare Brief")}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              report.approvalLocked ? "bg-bad-soft text-bad" : "bg-raised text-fg-2"
            }`}
          >
            {report.approvalLocked
              ? bt(
                  `승인 잠금 · 긴급 ${report.urgentOpenCount}건 / 열림 ${report.openPinCount}건`,
                  `Gate Locked · Urgent ${report.urgentOpenCount} / Open ${report.openPinCount}`,
                )
              : bt(
                  `열림 ${report.openPinCount}건 · 해결 ${report.resolvedPinCount}건`,
                  `Open ${report.openPinCount} · Resolved ${report.resolvedPinCount}`,
                )}
          </span>
        </div>
        <button
          type="button"
          data-testid="crv-energy-brief-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("브리프 접기", "Hide Brief")
              : bt("맞춤 배정·30초 브리프 열기", "Open Triage & 30s Brief")}
          </span>
          {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ENERGY_OPTIONS.map((opt) => {
              const active = energyState === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`crv-energy-band-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setEnergyState(opt.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-line bg-raised text-fg hover:border-accent"
                  }`}
                >
                  {bt(opt.labelKo, opt.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="crv-energy-deadline-toggle"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                hardDeadlineToday
                  ? "border-warn bg-warn text-accent-contrast"
                  : "border-line bg-raised text-fg hover:border-accent"
              }`}
            >
              {bt("승인 마감 긴급 (10분 첫 단계)", "Gate Deadline (10m Starter)")}
            </button>
            <button
              type="button"
              data-testid="crv-brief-walkin-toggle"
              aria-pressed={walkIn15m}
              onClick={() => setWalkIn15m((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                walkIn15m
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-raised text-fg hover:border-accent"
              }`}
            >
              {bt("15분 전 압축", "<15m Walk-In")}
            </button>
            <button
              type="button"
              data-testid="crv-brief-privacy-toggle"
              aria-pressed={privacyMaskEnabled}
              onClick={() => setPrivacyMaskEnabled((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                privacyMaskEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-raised text-fg hover:border-accent"
              }`}
            >
              {bt("민감정보 마스킹", "Privacy Mask")}
            </button>
          </div>

          <p className="text-xs text-fg-2" data-testid="crv-energy-coaching">
            {report.energyCoachingLine}
          </p>

          {report.doNowAction ? (
            <div
              data-testid="crv-energy-donow-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent bg-raised p-2.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-bold text-accent-contrast">
                    DO NOW · {report.doNowAction.estimatedMinutes}m
                  </span>
                  <span className="font-semibold text-fg">{report.doNowAction.title}</span>
                </div>
                <p className="text-xs text-fg-2">{report.doNowAction.microStarterStep}</p>
              </div>
              <button
                type="button"
                data-testid="crv-energy-donow-run"
                onClick={() => executeDoNow(report.doNowAction!)}
                className="min-h-11 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover"
              >
                {bt("지금 바로 점검", "Inspect Now")}
              </button>
            </div>
          ) : null}

          <div className="rounded-lg border border-line bg-raised p-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs font-semibold text-fg">
              <span>{report.headerLine}</span>
              <span className="text-fg-2">{bt("최신 답글 합의 우선", "Latest reply wins")}</span>
            </div>
            <div className="grid gap-1.5 text-xs sm:grid-cols-2">
              <div>
                <p className="font-semibold text-accent">[01 Must Do]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustDoItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-fg">[02 Must Know]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustKnowItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-warn">[03 Watch Out]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.watchOutItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-good">[04 Opening Move]</p>
                <p className="text-fg-2">{report.openingMove}</p>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="crv-brief-commitment-input"
                value={draftCommitment}
                onChange={(e) => setDraftCommitment(e.target.value)}
                onKeyDown={handleCommitmentKeyDown}
                placeholder={bt(
                  "비교 검수 약속·집중 항목 추가 (Enter 반영)",
                  "Add review commitment note (Enter to apply)",
                )}
                aria-label={bt("비교 검수 사전 약속 메모", "Compare review commitment note")}
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="crv-brief-commitment-apply"
                onClick={() => setAppliedCommitment(draftCommitment.trim())}
                className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                {bt("약속 반영", "Apply Note")}
              </button>
              <button
                type="button"
                data-testid="crv-brief-copy-btn"
                onClick={handleCopyBrief}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("30초 브리프 복사", "Copy 30s Brief")}</span>
              </button>
              <button
                type="button"
                data-testid="crv-brief-seed-btn"
                onClick={handleSendToFreshIdeas}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover"
              >
                <Send className="size-3.5" aria-hidden="true" />
                <span>{bt("Fresh Ideas 시드 전송", "Send to Fresh Ideas")}</span>
              </button>
            </div>
            {feedback ? (
              <p role={feedback.ok ? "status" : "alert"} className={`mt-1.5 inline-flex items-center gap-1 text-xs font-medium ${feedback.ok ? "text-good" : "text-bad"}`}>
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
