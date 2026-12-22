/**
 * 연속 대본(Scrivenings) 내 장면 도입부 즉각 진입(In Medias Res) 진단·압축 리프 툴바.
 */
import { Download, Zap } from "lucide-react";
import { useMemo } from "react";
import type {
  SceneSnapshotRecord,
  ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  auditScriveningsInMediasResOpenings,
  exportScriveningsInMediasResMarkdown,
  trimSceneThroatClearingOpeningsWithSnapshots,
} from "./story-scrivenings-in-medias-res-trimmer";

export interface StoryScriveningsInMediasResToolbarProps {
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

export function StoryScriveningsInMediasResToolbar({
  scenes,
  snapshots,
  onApply,
}: StoryScriveningsInMediasResToolbarProps) {
  const report = useMemo(() => auditScriveningsInMediasResOpenings(scenes), [scenes]);

  return (
    <div className="space-y-1.5 border-t border-line pt-2 text-xs [word-break:keep-all]">
      <p data-testid="scrivenings-inmediasres-badge" className="tabular-nums text-fg-2">
        {report.summaryKo}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {!report.isInMediasResSharp ? (
          <button
            type="button"
            data-testid="scrivenings-trim-inmediasres-btn"
            onClick={() => {
              const res = trimSceneThroatClearingOpeningsWithSnapshots(
                scenes,
                snapshots,
                new Date().toISOString(),
              );
              if (res.trimmedSceneCount > 0) {
                onApply({
                  scenes: res.nextScenes,
                  snapshots: res.nextSnapshots,
                  messageKo: `대사 줄은 그대로 보존하고 늘어지던 도입 상투 지문 ${res.trimmedSceneCount}곳을 현장 즉각 진입 묘사로 압축했어요.`,
                });
              }
            }}
            className={`${BTN_BASE} flex-1 border-accent/50 bg-accent-soft text-accent`}
          >
            <Zap className="size-3.5" aria-hidden="true" />
            <span>도입 상투문 즉각 진입 압축 ({report.slowSceneCount}곳 · 원본 보관)</span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="scrivenings-export-inmediasres-md-btn"
          disabled={scenes.length === 0}
          onClick={() => {
            triggerStoryTextDownload(
              "scrivenings-in-medias-res.in-medias-res.md",
              exportScriveningsInMediasResMarkdown("연속 대본", scenes),
              "text/markdown;charset=utf-8",
            );
          }}
          className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>즉각 진입표(.md)</span>
        </button>
      </div>
    </div>
  );
}
