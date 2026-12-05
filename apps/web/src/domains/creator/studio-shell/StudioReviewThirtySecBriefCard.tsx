import { useMemo, useState } from "react";
import { ArrowUpRight, CalendarClock, Check, ChevronDown, ChevronUp, Clock, ClipboardCopy } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { buildReviewSessionThirtySecBrief } from "../fresh-ideas/studio-surface-meeting-brief-bridge";
import type { StudioReviewCollaboratorRole, StudioReviewSession } from "../studio-review-workflow";

export function StudioReviewThirtySecBriefCard({
  session,
  activeRole,
  locale = "ko",
  onSelectCut,
}: {
  readonly session: StudioReviewSession;
  readonly activeRole: StudioReviewCollaboratorRole;
  readonly locale?: "ko" | "en";
  readonly onSelectCut: (cutId: string) => void;
}) {
  const bt = useBilingual("StudioReviewThirtySecBriefCard");
  const [expanded, setExpanded] = useState(false);
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [commitmentDraft, setCommitmentDraft] = useState("");
  const [committedNote, setCommittedNote] = useState("");
  const [copied, setCopied] = useState(false);

  const brief = useMemo(
    () =>
      buildReviewSessionThirtySecBrief({
        session,
        activeRole,
        locale,
        walkIn15m,
        customCommitment: committedNote,
      }),
    [session, activeRole, locale, walkIn15m, committedNote],
  );

  const copyBrief = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(brief.clipboardText);
      }
    } catch {
      // Clipboard unavailable
    }
    setCopied(true);
  };

  return (
    <section
      data-testid="studio-review-thirty-sec-brief"
      aria-label={bt("30초 검수 미팅 브리프", "30-Second Review Sync Brief")}
      className="rounded-2xl border border-line bg-panel p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarClock size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="font-bold text-fg">
            {bt("30초 검수·협업 미팅 브리프", "30-Second Review Sync Brief")}
          </span>
          <span className="rounded-full border border-line bg-card px-2 py-0.5 font-mono text-[11px] tabular-nums text-fg-2">
            {bt(
              `열림 ${brief.openActionCount} · 종결 ${brief.settledCount}`,
              `Open ${brief.openActionCount} · Settled ${brief.settledCount}`,
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={walkIn15m}
            data-testid="review-thirty-sec-walkin-toggle"
            onClick={() => {
              setWalkIn15m((prev) => !prev);
              setExpanded(true);
            }}
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
              walkIn15m
                ? "border-warn bg-warn/10 text-warn"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            <Clock size={13} aria-hidden="true" />
            <span>{bt("15분 입실 긴급", "15m Walk-In")}</span>
          </button>

          <button
            type="button"
            data-testid="review-thirty-sec-copy-btn"
            onClick={() => void copyBrief()}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <ClipboardCopy size={13} aria-hidden="true" />}
            <span>{bt("브리프 복사", "Copy brief")}</span>
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            data-testid="review-thirty-sec-brief-toggle"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-raised px-2.5 py-1 text-xs font-semibold text-fg"
          >
            <span>{expanded ? bt("브리프 접기", "Hide brief") : bt("브리프 펼치기", "Open brief")}</span>
            {expanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div data-testid="review-thirty-sec-brief-body" className="mt-3 space-y-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              aria-label={bt("검수 미팅 약속 메모", "Review meeting commitment note")}
              data-testid="review-thirty-sec-commitment-input"
              value={commitmentDraft}
              placeholder={bt(
                "이번 검수 회의에서 먼저 공유할 약속·수정 기준을 한 줄로 적어주세요",
                "Add a promised fix or sign-off note to highlight first",
              )}
              onChange={(e) => setCommitmentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  setCommittedNote(commitmentDraft.trim());
                }
              }}
              className="min-h-11 min-w-[200px] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
            />
            <button
              type="button"
              data-testid="review-thirty-sec-commitment-apply"
              onClick={() => setCommittedNote(commitmentDraft.trim())}
              className="min-h-11 rounded-lg border border-line bg-card px-3 py-1 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
            >
              {bt("반영", "Apply")}
            </button>
          </div>

          <div data-testid="review-thirty-sec-glance" className="space-y-1 rounded-lg border border-accent/45 bg-card p-2.5">
            <p className="font-mono text-[11px] text-fg-3">{brief.headerLine}</p>
            <p className="font-semibold text-fg">{brief.glanceCard.contextAndGoal}</p>
            <p className="text-fg-2">{brief.glanceCard.yourCoreMove}</p>
            <p className="text-warn">{brief.glanceCard.topRisk}</p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div data-testid="review-thirty-sec-must-do" className="rounded-lg border border-line bg-card p-2.5">
              <span className="font-mono text-[11px] font-semibold text-accent">[01 Must Do]</span>
              <ul className="mt-1 space-y-1 text-fg">
                {brief.mustDoItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {brief.openTargetCutIds.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-2">
                  {brief.openTargetCutIds.map((cutId) => (
                    <button
                      key={cutId}
                      type="button"
                      data-testid={`review-brief-focus-cut-${cutId}`}
                      onClick={() => onSelectCut(cutId)}
                      className="inline-flex min-h-8 items-center gap-1 rounded border border-accent/50 bg-panel px-2 py-0.5 font-mono text-[11px] text-fg hover:bg-raised"
                    >
                      <span>{cutId}</span>
                      <ArrowUpRight size={11} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div data-testid="review-thirty-sec-must-know" className="rounded-lg border border-line bg-card p-2.5">
              <span className="font-mono text-[11px] font-semibold text-good">[02 Must Know]</span>
              <ul className="mt-1 space-y-1 text-fg-2">
                {brief.mustKnowItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div data-testid="review-thirty-sec-watch-out" className="rounded-lg border border-line bg-card p-2.5">
              <span className="font-mono text-[11px] font-semibold text-warn">[03 Watch Out]</span>
              <ul className="mt-1 space-y-1 text-fg-2">
                {brief.watchOutItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div data-testid="review-thirty-sec-opening-move" className="rounded-lg border border-line bg-card p-2.5">
              <span className="font-mono text-[11px] font-semibold text-fg">[04 Opening Move]</span>
              <p className="mt-1 font-medium leading-5 text-fg">{brief.openingMove}</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
