import { ArrowRight, BookOpen, BookmarkCheck, Layers, X } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { MaterialDropPayload, StudioCreateHandoffKind } from "./studio-create-handoff-stage";

interface StudioCreateHandoffBannerProps {
  readonly materialDrop: MaterialDropPayload | null;
  readonly handoffKind: StudioCreateHandoffKind | null;
  readonly handoffTitle: string | null;
  readonly handoffSummary: string | null;
  readonly ready: boolean;
  readonly creating: boolean;
  readonly onQuickLaunchWithMaterial: () => void;
  readonly onDismissMaterial: () => void;
  readonly onQuickLaunchHandoff: () => void;
}

/**
 * 리서치 소재 전달(`toonstudio.material-drop.v1`) 수신 배너와
 * 스토리 랩·3컷 리믹스·쉬운 웹툰 인계 시 3단계 폼 마찰을 없애는 1클릭 퀵오픈 바.
 */
export function StudioCreateHandoffBanner({
  materialDrop,
  handoffKind,
  handoffTitle,
  handoffSummary,
  ready,
  creating,
  onQuickLaunchWithMaterial,
  onDismissMaterial,
  onQuickLaunchHandoff,
}: StudioCreateHandoffBannerProps) {
  const bt = useBilingual("StudioCreateHandoffBanner");
  if (!materialDrop && !handoffKind) return null;

  const handoffCopy = handoffKind === "story-lab"
    ? {
        badge: bt("스토리 연구실 기획 도착", "Story Lab draft ready"),
        title: handoffTitle || bt("작성한 인물·갈등 기획을 콘티로 이어가요", "Turn your story plan into panels"),
        summary: handoffSummary || bt("주인공·욕망·장애물·대가 4가지 기획 내용이 첫 원고 콘티에 자동으로 담겨요.", "Your character, desire, obstacle, and stakes load directly into your storyboard."),
      }
    : handoffKind === "easy-comic"
      ? {
          badge: bt("쉬운 웹툰 콘티 도착", "Easy Comic storyboard ready"),
          title: handoffTitle || bt("쉬운 웹툰 컷과 대사를 그대로 이어가요", "Continue your Easy Comic cuts"),
          summary: handoffSummary || bt("작성한 컷 구성과 대사·효과음을 프로 원고 캔버스로 바로 가져와요.", "Brings your cuts, dialogue, and SFX straight into the studio canvas."),
        }
      : {
          badge: bt("3컷 연출 리믹스 준비됨", "3-cut remix ready"),
          title: handoffTitle || bt("선택한 3컷 연출 템플릿으로 바로 그려요", "Start drawing with this 3-cut rhythm"),
          summary: handoffSummary || bt("3컷 세로 스크롤 규격과 연출 가이드를 1클릭으로 캔버스에 열어요.", "Opens a vertical 3-cut canvas with the selected rhythm in one click."),
        };

  return (
    <div className="mt-4 space-y-3" data-testid="studio-create-handoff-rail">
      {materialDrop ? (
        <section
          aria-label={bt("리서치에서 보낸 참고 자료", "Reference material from Research")}
          data-testid="studio-create-material-drop-banner"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-accent/50 bg-panel px-4 py-3 text-sm text-fg [word-break:keep-all]"
        >
          {materialDrop.thumbnailUrl ? (
            <img
              src={materialDrop.thumbnailUrl}
              alt={materialDrop.title}
              width={56}
              height={42}
              loading="lazy"
              decoding="async"
              className="h-11 w-14 shrink-0 rounded-lg border border-line object-cover"
            />
          ) : (
            <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <BookmarkCheck size={18} />
            </span>
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-semibold text-accent">{bt("리서치 참고 자료 도착", "Reference arrived from Research")}</p>
            <p className="truncate font-semibold text-fg" data-testid="material-drop-title">{materialDrop.title}</p>
            <p className="text-xs text-fg-2" data-testid="material-drop-source">
              {bt(`출처: ${materialDrop.provider} · 유형: ${materialDrop.kind}`, `Source: ${materialDrop.provider} · Type: ${materialDrop.kind}`)}
              {materialDrop.tags.length > 0 ? ` · ${materialDrop.tags.slice(0, 3).join(", ")}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="material-drop-quick-start"
              disabled={!ready || creating}
              onClick={onQuickLaunchWithMaterial}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2 disabled:opacity-50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <span>{bt("원고에 참고로 담고 바로 시작", "Add reference & start now")}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="material-drop-dismiss"
              aria-label={bt("참고 자료 비우기", "Dismiss reference material")}
              onClick={onDismissMaterial}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}

      {handoffKind ? (
        <section
          aria-label={handoffCopy.badge}
          data-testid="studio-create-handoff-quickbar"
          data-handoff-kind={handoffKind}
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-line-strong bg-card px-4 py-3 text-sm text-fg [word-break:keep-all]"
        >
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            {handoffKind === "story-lab" ? <BookOpen size={17} /> : <Layers size={17} />}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-semibold text-accent">{handoffCopy.badge}</p>
            <p className="truncate font-semibold text-fg">{handoffCopy.title}</p>
            <p className="text-xs text-fg-2">{handoffCopy.summary}</p>
          </div>
          <button
            type="button"
            data-testid="studio-create-handoff-quick-open"
            disabled={!ready || creating}
            onClick={onQuickLaunchHandoff}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2 disabled:opacity-50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            <span>{bt("바로 캔버스 열기", "Open canvas now")}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      ) : null}
    </div>
  );
}
