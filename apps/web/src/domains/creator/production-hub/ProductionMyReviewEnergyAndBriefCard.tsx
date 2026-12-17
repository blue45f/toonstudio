import { ArrowRight, BatteryCharging, ChevronDown, ChevronUp, ClipboardCheck, Copy, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";

import type { EnergyBandwidthState } from "../editorial-remix/advisory/advisory-voice-chain";
import { publishPaceHandoffToFreshIdeas } from "../editorial-remix/pacing/spark-pace-motion-bridge";
import { buildMyReviewTriageEnergyAndBrief } from "../editorial-remix/advisory/task-triage-brief";
import {
  buildMyReviewTargetCutHref,
  type MyReviewTriageFilters,
  type MyReviewTriageItem,
} from "./production-my-review-triage-model";

export interface ProductionMyReviewEnergyAndBriefCardProps {
  readonly items: readonly MyReviewTriageItem[];
  readonly allCount: number;
  readonly myCount: number;
  readonly filters: MyReviewTriageFilters;
  readonly onItemClick?: ((item: MyReviewTriageItem) => void) | undefined;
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

export function ProductionMyReviewEnergyAndBriefCard(
  props: ProductionMyReviewEnergyAndBriefCardProps,
) {
  const { items, allCount, myCount, filters, onItemClick } = props;
  const bt = useBilingual("ProductionMyReviewEnergyAndBriefCard");
  const activeLocale = useI18n((s) => s.lang);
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
      buildMyReviewTriageEnergyAndBrief({
        items,
        allCount,
        myCount,
        lang,
        energyState,
        hardDeadlineToday,
        walkIn15m,
        customCommitment: appliedCommitment,
        privacyMaskEnabled,
      }),
    [
      items,
      allCount,
      myCount,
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

  const handleCopyBrief = (): void => {
    void copyText(report.clipboardText)
      .then((ok) => {
        showFeedback(ok ? bt("30초 내 검수 브리프를 복사했어요.", "Copied 30s review triage brief.") : bt("복사하지 못했어요. 화면 내용을 직접 선택해 복사해 주세요.", "Could not copy. Select the content on screen and copy it manually."), ok);
      })
      .catch(() => undefined);
  };

  const handleSendToFreshIdeas = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    showFeedback(
      bt(
        "내 검수 큐 요약을 Fresh Ideas 시드함으로 전송했어요.",
        "Sent review triage brief to Fresh Ideas seed inbox.",
      ),
    );
  };

  return (
    <div
      data-testid="my-review-energy-brief-card"
      className="mt-3 rounded-2xl border border-line bg-panel p-3 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <BatteryCharging className="size-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {bt(
              "에너지 맞춤 DO NOW 배정 · 30초 내 검수 브리프",
              "Energy DO NOW Triage · 30s Review Brief",
            )}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
              report.overdueCount > 0 ? "bg-bad-soft text-bad" : "bg-card text-fg-2"
            }`}
          >
            {report.overdueCount > 0
              ? bt(
                  `기한지남 ${report.overdueCount}건 · 활성 ${report.totalFilteredCount}건`,
                  `Overdue ${report.overdueCount} · Active ${report.totalFilteredCount}`,
                )
              : bt(
                  `활성 ${report.totalFilteredCount}건 · 24h 임박 ${report.urgent24hCount}건`,
                  `Active ${report.totalFilteredCount} · <24h ${report.urgent24hCount}`,
                )}
          </span>
        </div>
        <button
          type="button"
          data-testid="my-review-energy-brief-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>
            {expanded
              ? bt("배정·브리프 접기", "Hide Triage")
              : bt("DO NOW·30초 브리프 열기", "Open DO NOW & Brief")}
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
                  data-testid={`my-review-energy-${band.id}`}
                  aria-pressed={active}
                  onClick={() => setEnergyState(band.id)}
                  className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
                  }`}
                >
                  {bt(band.labelKo, band.labelEn)}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="my-review-deadline-toggle"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                hardDeadlineToday
                  ? "border-warn bg-warn text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-accent hover:text-fg"
              }`}
            >
              {bt("오늘 마감 긴급 (10분 첫 단계)", "Deadline Today (10m Starter)")}
            </button>
            <button
              type="button"
              data-testid="my-review-walkin-toggle"
              aria-pressed={walkIn15m}
              onClick={() => setWalkIn15m((v) => !v)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold ${
                walkIn15m
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {bt("15분 전 압축", "<15m Walk-In")}
            </button>
            <button
              type="button"
              data-testid="my-review-privacy-toggle"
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

          {report.doNowEntry ? (
            <div
              data-testid="my-review-donow-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-card p-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent">
                    DO NOW · {report.doNowEntry.estimatedMinutes}m
                  </span>
                  <span className="font-semibold text-fg">
                    {report.doNowEntry.item.cutId} · {report.doNowEntry.item.title}
                  </span>
                </div>
                <p className="text-xs text-fg-2">{report.doNowEntry.microStarterStep}</p>
              </div>
              <Link
                to={buildMyReviewTargetCutHref(report.doNowEntry.item, filters)}
                data-testid="my-review-donow-link"
                onClick={() => onItemClick?.(report.doNowEntry!.item)}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                <span>{bt("DO NOW 컷 바로 열기", "Open DO NOW Cut")}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}

          <div className="rounded-xl border border-line bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-semibold">
              <span>{report.headerLine}</span>
              <span className="text-fg-2">{report.glanceCard.yourCoreMove}</span>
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

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <input
                type="text"
                data-testid="my-review-commitment-input"
                value={draftCommitment}
                onChange={(e) => setDraftCommitment(e.target.value)}
                onKeyDown={handleCommitmentKeyDown}
                placeholder={bt(
                  "검수 회의 전 약속·메모 입력 (Enter 반영)",
                  "Add review sync commitment (Enter to apply)",
                )}
                aria-label={bt("내 검수 사전 약속 메모", "Review triage commitment note")}
                className="min-h-11 min-w-[180px] flex-1 rounded-xl border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="my-review-copy-brief-btn"
                onClick={handleCopyBrief}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="size-3.5" aria-hidden="true" />
                <span>{bt("30초 브리프 복사", "Copy 30s Brief")}</span>
              </button>
              <button
                type="button"
                data-testid="my-review-seed-btn"
                onClick={handleSendToFreshIdeas}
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
