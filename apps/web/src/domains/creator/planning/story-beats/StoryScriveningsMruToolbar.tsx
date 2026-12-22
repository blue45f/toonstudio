/**
 * 연속 대본(Scrivenings) 내 자극-반응 단위(MRU: 외부 자극 → 신체 반응) 인과 어순 진단·교정 바.
 */
import { ArrowRightLeft, Download } from "lucide-react";
import { useMemo } from "react";
import type {
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditScriveningsMruCausalOrder,
  exportScriveningsMruAuditMarkdown,
  repairScriveningsMruOrderWithSnapshots,
} from "./story-scrivenings-mru-stimulus-reaction-fixer";

export interface StoryScriveningsMruToolbarProps {
  readonly scenes: readonly ScriptSceneCard[];
  readonly snapshots: readonly SceneSnapshotRecord[];
  readonly onApply: (patch: {
    readonly scenes: readonly ScriptSceneCard[];
    readonly snapshots: readonly SceneSnapshotRecord[];
    readonly messageKo: string;
  }) => void;
}

const BTN_BASE =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryScriveningsMruToolbar({
  scenes,
  snapshots,
  onApply,
}: StoryScriveningsMruToolbarProps) {
  const mruAudit = useMemo(() => auditScriveningsMruCausalOrder(scenes), [scenes]);

  return (
    <div className="space-y-1.5 border-t border-line pt-2 text-xs [word-break:keep-all]">
      <p data-testid="scrivenings-mru-order-badge" className="tabular-nums text-fg-2">
        {mruAudit.summaryKo}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {!mruAudit.isMruClean ? (
          <button
            type="button"
            data-testid="scrivenings-repair-mru-order-btn"
            onClick={() => {
              const res = repairScriveningsMruOrderWithSnapshots(
                scenes,
                snapshots,
                new Date().toISOString(),
              );
              if (res.repairedCount > 0) {
                onApply({
                  scenes: res.nextScenes,
                  snapshots: res.nextSnapshots,
                  messageKo: `대사 원문은 그대로 보존하고 반응이 자극보다 앞선 지문 ${res.repairedCount}곳을 자극→반응 순서로 교정했어요.`,
                });
              }
            }}
            className={`${BTN_BASE} flex-1 border-accent/50 bg-accent-soft text-accent`}
          >
            <ArrowRightLeft className="size-3.5" aria-hidden="true" />
            <span>자극→반응 어순 교정 ({mruAudit.invertedCount}곳 · 원본 보관)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="scrivenings-export-mru-md-btn"
          disabled={scenes.length === 0}
          onClick={() => {
            triggerStoryTextDownload(
              "scrivenings-mru-causality.mru-audit.md",
              exportScriveningsMruAuditMarkdown("연속 대본", scenes),
              "text/markdown;charset=utf-8",
            );
          }}
          className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>MRU 인과표(.md)</span>
        </button>
      </div>
    </div>
  );
}
