import { latestProductionCuts, type ClarificationThread, type CutPlan, type ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { StickyNote } from "lucide-react";
import type { MouseEvent as ReactMouseEvent } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { episodeQuestionAnchor, isOpenBlocking, placeEpisodeNotes } from "./episode-cut-strip-model";
import "./episode-cut-strip.css";

/** 컷 축소판. 상태마다 테두리·채움·도장 모양이 달라 색 없이도 읽힌다. */
function CutThumbArt({ cut }: { readonly cut: CutPlan }) {
  const variant = cut.order % 3;
  return (
    <svg viewBox="0 0 60 80" className="cut-strip__art" data-status={cut.status} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="58" height="78" rx="2" className="cut-strip__frame" />
      {variant === 0 ? <path d="M8 58 q14 -18 24 -6 t22 -8" className="cut-strip__ink" /> : null}
      {variant === 1 ? <><circle cx="30" cy="30" r="10" className="cut-strip__ink" /><path d="M14 72 q16 -22 32 0" className="cut-strip__ink" /></> : null}
      {variant === 2 ? <><path d="M6 50 h48" className="cut-strip__ink" /><path d="M20 50 l8 -18 l8 18" className="cut-strip__ink" /></> : null}
      {cut.status === "approved" || cut.status === "locked" ? (
        <g className="cut-strip__stamp" transform="rotate(-12 44 64)"><circle cx="44" cy="64" r="9" /><path d="M39.5 64 l3.5 3.5 l6 -7" /></g>
      ) : null}
    </svg>
  );
}

function jumpTo(event: ReactMouseEvent<HTMLAnchorElement>, threadId: string) {
  const target = document.getElementById(episodeQuestionAnchor(threadId));
  if (!target) return;
  event.preventDefault();
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  target.scrollIntoView?.({ block: "center", behavior: reduce ? "auto" : "smooth" });
  target.focus({ preventScroll: true });
}

function NoteChip({ thread, compact }: { readonly thread: ClarificationThread; readonly compact?: boolean }) {
  const bt = useBilingual("EpisodeCutStrip");
  const blocking = isOpenBlocking(thread);
  return (
    <a href={`#${episodeQuestionAnchor(thread.id)}`} className="cut-strip__note" data-blocking={blocking || undefined}
      data-compact={compact || undefined} title={thread.question}
      aria-label={formatI18nTemplate(bt("의견{v0}: {v1}", "Note{v0}: {v1}"), { v0: String(blocking ? bt("(진행 막힘)", " (blocking)") : ""), v1: String(thread.question) })}
      onClick={(event) => jumpTo(event, thread.id)}>
      <StickyNote size={14} aria-hidden="true" />
      {compact ? null : <span aria-hidden="true">{thread.question}</span>}
    </a>
  );
}

interface EpisodeCutStripProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
  readonly clarifications: readonly ClarificationThread[];
}

/**
 * 회차 방의 주인공: 컷 축소판 한 줄. 고칠 컷에는 붉은 동그라미, 컷 의견은 컷 위 쪽지,
 * 회차 전체 의견은 줄 아래 쪽지.
 * 쪽지를 누르면 아래 질문·결정 목록의 그 의견으로 간다.
 */
export function EpisodeCutStrip({ aggregate, episodeId, clarifications }: EpisodeCutStripProps) {
  const bt = useBilingual("EpisodeCutStrip");
  const cuts = latestProductionCuts(aggregate.cutPlans)
    .filter((cut) => cut.projectId === aggregate.projectId && cut.episodeId === episodeId)
    .slice()
    .sort((left, right) => left.order - right.order);
  if (cuts.length === 0) return null;
  const placed = placeEpisodeNotes(cuts, clarifications);
  const fixCount = placed.cuts.filter((entry) => entry.needsFix).length;
  return (
    <section className="cut-strip" aria-label={formatI18nTemplate(bt("컷 {v0}개", "{v0} cut(s)"), { v0: cuts.length })}>
      <ol className="cut-strip__row">
        {placed.cuts.map(({ cut, notes, needsFix }) => (
          <li key={cut.cutId} className="cut-strip__cut" data-fix={needsFix || undefined}>
            <span className="cut-strip__thumb" title={cut.framing}>
              <CutThumbArt cut={cut} />
              {needsFix ? <span className="cut-strip__ring" aria-hidden="true" /> : null}
            </span>
            {notes.length ? (
              <span className="cut-strip__notes">{notes.map((thread) => <NoteChip key={thread.id} thread={thread} compact />)}</span>
            ) : null}
            <span className="cut-strip__label">
              <span aria-hidden="true">{cut.order}</span>
              <span className="sr-only">{formatI18nTemplate(bt("{v0}컷 {v1}{v2}", "Cut {v0} {v1}{v2}"), { v0: String(cut.order), v1: String(cut.framing), v2: String(needsFix ? bt(", 고칠 컷", ", needs a fix") : "") })}</span>
            </span>
          </li>
        ))}
      </ol>
      {placed.loose.length ? (
        <div className="cut-strip__loose" aria-label={bt("회차 의견", "Episode notes")}>
          {placed.loose.map((thread) => <NoteChip key={thread.id} thread={thread} />)}
        </div>
      ) : null}
      {fixCount > 0 ? <p className="sr-only">{formatI18nTemplate(bt("고칠 컷 {v0}개", "Cuts needing a fix: {v0}"), { v0: fixCount })}</p> : null}
    </section>
  );
}
