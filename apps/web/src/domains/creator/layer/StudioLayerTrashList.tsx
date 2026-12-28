import { Crosshair, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing } from "./studio-layer-navigator-row-ui";
import type { RecentlyDeletedTrashEntry } from "./studio-layer-quick-maintenance";

type StudioLayerTrashListProps = Readonly<{
  entries: readonly RecentlyDeletedTrashEntry[];
  mutationDisabled: boolean;
  onRestore: (entryId: string) => void;
  onPurge: (entryId: string) => void;
}>;

function StudioLayerTrashList({ entries, mutationDisabled, onRestore, onPurge }: StudioLayerTrashListProps) {
  const bt = useBilingual("studio.layerTrash");
  const [purgeConfirmId, setPurgeConfirmId] = useState<string | null>(null);

  if (entries.length === 0) {
    return <p className="text-fg-3">{bt("최근 삭제한 레이어·원고 항목이 없어요.", "Nothing deleted recently.")}</p>;
  }

  return (
    <ul className="space-y-1">
      {entries.map(({ entryId, kind, label }) => {
        const confirming = purgeConfirmId === entryId;
        return (
          <li key={entryId} className="flex items-center justify-between gap-1.5 rounded border border-line/70 bg-card px-2 py-1">
            <span className="truncate font-medium text-fg">{kind === "manuscript" ? bt("원고", "Manuscript") : bt("레이어", "Layer")} · {label}</span>
            <button
              type="button"
              disabled={mutationDisabled}
              onClick={() => { setPurgeConfirmId(null); onRestore(entryId); }}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded border border-line px-2 font-semibold text-fg hover:bg-raised"
            >
              <RotateCcw size={12} /> {bt("복구", "Restore")}
            </button>
            <button
              type="button"
              onClick={() => {
                setPurgeConfirmId(confirming ? null : entryId);
                if (confirming) onPurge(entryId);
              }}
              className={confirming ? "inline-flex min-h-11 shrink-0 items-center gap-1 rounded border border-bad/50 bg-bad/10 px-2 font-semibold text-bad" : "inline-flex min-h-11 shrink-0 items-center rounded border border-line px-2 text-fg-3 hover:text-bad"}
              aria-label={formatI18nTemplate(confirming ? bt("{name} 영구 삭제 확정, 복구할 수 없어요", "Confirm delete {name}; this can't be undone") : bt("{name} 영구 삭제", "Delete {name} for good"), { name: label })}
              title={confirming ? bt("한 번 더 누르면 복구할 수 없이 삭제해요", "Press once more to delete it for good") : bt("영구 삭제", "Delete for good")}
            >
              {confirming ? bt("삭제 확정", "Confirm delete") : <X size={12} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type StudioLayerMaintenancePanelProps = StudioLayerTrashListProps & Readonly<{
  emptyCount: number;
  soloActive: boolean;
  onCleanup: () => void;
  onExitSolo: () => void;
}>;

export function StudioLayerMaintenancePanel({
  entries, mutationDisabled, onRestore, onPurge, emptyCount, soloActive, onCleanup, onExitSolo,
}: StudioLayerMaintenancePanelProps) {
  const bt = useBilingual("studio.layerTrash");
  return (
    <details data-testid="layer-navigator-maintenance-details" className="mt-1.5 rounded-lg border border-line/60 bg-card/60">
      <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-semibold text-fg-2 select-none hover:bg-raised [word-break:keep-all]", focusRing)}>
        <span className="tabular-nums">{bt("빠른 정리 · 휴지통", "Clean up · trash")} ({emptyCount}/{entries.length})</span>
        {soloActive ? <span className="rounded bg-accent-soft/50 px-1.5 py-0.5 text-xs text-accent">{bt("이 레이어만 보기 중", "Solo on")}</span> : null}
      </summary>
      <div className="space-y-1.5 border-t border-line/50 p-2 text-xs">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={mutationDisabled || emptyCount === 0} onClick={onCleanup} className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-card px-2.5 font-semibold text-fg hover:bg-raised disabled:opacity-45 [word-break:keep-all]">
            <Trash2 size={13} /> {bt("빈 레이어 일괄 삭제", "Delete empty layers")} ({emptyCount})
          </button>
          {soloActive ? (
            <button type="button" onClick={onExitSolo} className="inline-flex min-h-11 items-center gap-1 rounded-md border border-accent/40 bg-accent-soft/40 px-2.5 font-semibold text-accent [word-break:keep-all]">
              <Crosshair size={13} /> {bt("전체 레이어 보기", "Show all layers")}
            </button>
          ) : null}
        </div>
        <StudioLayerTrashList entries={entries} mutationDisabled={mutationDisabled} onRestore={onRestore} onPurge={onPurge} />
      </div>
    </details>
  );
}
