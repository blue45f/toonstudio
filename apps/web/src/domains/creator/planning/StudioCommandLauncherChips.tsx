import { Download, History, Layers, LayoutGrid, MessageSquare, Pencil } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_ICON_STROKE } from "../workspace/chrome-ui";
import type { StudioSearchResult } from "../studio-command-search";

export type StudioCommandStageId = "all" | "draw" | "layer" | "balloon" | "export";

export interface StudioCommandRecentItem {
  readonly result: StudioSearchResult;
  readonly label: string;
  readonly shortcut?: string;
  readonly inert: boolean;
}

const STUDIO_COMMAND_STAGES = Object.freeze([
  { id: "all", ko: "전체", en: "All", icon: LayoutGrid },
  { id: "draw", ko: "그리기", en: "Draw", icon: Pencil },
  { id: "layer", ko: "레이어", en: "Layers", icon: Layers },
  { id: "balloon", ko: "말풍선", en: "Balloons", icon: MessageSquare },
  { id: "export", ko: "출고", en: "Export", icon: Download },
] as const);

const CHIP_BASE = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border text-xs [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function StudioCommandShortcutBadge({
  shortcut,
  compact = false,
}: {
  readonly shortcut: string;
  readonly compact?: boolean;
}) {
  return (
    <kbd
      className={`inline-flex shrink-0 items-center justify-center rounded border border-line-strong/70 font-mono text-[11px] font-medium leading-none tracking-tight text-fg-2 tabular-nums ${
        compact ? "min-w-5 bg-panel px-1 py-0.5" : "min-w-6 bg-card px-1.5 py-0.5"
      }`}
    >
      {shortcut}
    </kbd>
  );
}

interface StudioCommandLauncherChipsProps {
  readonly stage: StudioCommandStageId;
  readonly onSelectStage: (stage: StudioCommandStageId) => void;
  readonly recentItems: readonly StudioCommandRecentItem[];
  readonly onActivateRecent: (result: StudioSearchResult) => void;
  readonly onClearRecent: () => void;
  readonly emptyStageInScope: boolean;
  readonly canWidenScope: boolean;
  readonly onWidenScope: () => void;
}

export function StudioCommandLauncherChips({
  stage,
  onSelectStage,
  recentItems,
  onActivateRecent,
  onClearRecent,
  emptyStageInScope,
  canWidenScope,
  onWidenScope,
}: StudioCommandLauncherChipsProps) {
  const bt = useBilingual("studio.commandSearch");

  return (
    <div data-studio-command-launcher-bar="true" className="space-y-2 px-1 pb-2 pt-1">
      <section aria-label={bt("작업 단계별 필터", "Filter by workflow stage")} data-studio-command-stage-chips="true">
        <div className="flex flex-wrap items-center gap-1.5">
          {STUDIO_COMMAND_STAGES.map(({ id, ko, en, icon: Icon }) => {
            const active = stage === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                data-studio-command-stage={id}
                onClick={() => onSelectStage(id)}
                className={`${CHIP_BASE} px-3 font-semibold ${
                  active
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                }`}
              >
                <Icon size={14} strokeWidth={STUDIO_ICON_STROKE} aria-hidden className="shrink-0" />
                <span>{bt(ko, en)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {recentItems.length > 0 ? (
        <section aria-label={bt("방금 쓴 동작", "Recently used actions")} data-studio-command-recent-bar="true" className="border-t border-line/60 pt-2">
          <div className="mb-1 flex items-center justify-between gap-2 px-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <History size={13} strokeWidth={STUDIO_ICON_STROKE} aria-hidden className="shrink-0 text-fg-3" />
              {bt("방금 쓴 동작", "Recently used")}
            </span>
            <button
              type="button"
              onClick={onClearRecent}
              className="min-h-11 rounded-lg px-2 text-xs text-fg-3 transition-colors motion-reduce:transition-none hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("비우기", "Clear")}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {recentItems.map((item) => (
              <button
                key={item.result.entry.id}
                type="button"
                disabled={item.inert}
                data-studio-command-recent-id={item.result.entry.id}
                onClick={() => onActivateRecent(item.result)}
                className={`${CHIP_BASE} max-w-full border-line bg-card px-2.5 font-medium text-fg hover:border-line-strong hover:bg-raised disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <span className="truncate">{item.label}</span>
                {item.shortcut ? <StudioCommandShortcutBadge shortcut={item.shortcut} compact /> : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {emptyStageInScope ? (
        <div className="px-2 py-6 text-center text-xs text-fg-3 [word-break:keep-all]">
          <p>{bt("이 단계의 항목이 현재 검색 범위에 없어요.", "No items for this stage in the current scope.")}</p>
          {canWidenScope ? (
            <button
              type="button"
              onClick={onWidenScope}
              className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none hover:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("전체 범위로 보기", "Show all scopes")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
