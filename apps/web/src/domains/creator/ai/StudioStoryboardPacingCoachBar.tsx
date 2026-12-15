/**
 * StudioStoryboardPacingCoachBar.tsx
 *
 * 스토리보드 컨트롤 룸 상단 인라인 스크롤 연출 리듬 · 샷 다양성 진단 및
 * 미지정 페이지 웹툰 표준 샷·앵글 리듬 비파괴 자동 배정(되돌리기 지원) 바.
 */
import { Film, RotateCcw, Wand2 } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import {
  CameraAngleDiagramSvg,
  ShotTypeFrameSvg,
} from "../components/StudioShotAngleVisualGuide";
import {
  shotTagPlainSummary,
  type ShotTagPatch,
} from "../canvas/panel-shot-tags";
import type { StoryboardGridPage } from "../planning/StudioStoryboardGridPanel";

import { cn } from "@/shared/lib/utils";

interface ShotPresetStep {
  readonly shotType: string;
  readonly cameraAngle: string;
}

const WEBTOON_RHYTHM_CYCLE: readonly ShotPresetStep[] = [
  { shotType: "ws", cameraAngle: "eye-level" },
  { shotType: "ms", cameraAngle: "eye-level" },
  { shotType: "ots", cameraAngle: "eye-level" },
  { shotType: "cu", cameraAngle: "high" },
  { shotType: "ecu", cameraAngle: "dutch" },
  { shotType: "ws", cameraAngle: "low" },
];

interface PreviousShotSnapshot {
  readonly pageId: string;
  readonly shotType: string | undefined;
  readonly cameraAngle: string | undefined;
}

export interface StudioStoryboardPacingCoachBarProps {
  readonly pages: readonly StoryboardGridPage[];
  readonly continuityRisks: number;
  readonly onShotTagChange?: (pageId: string, patch: ShotTagPatch) => void;
  readonly onFocusContinuityFilter: () => void;
}

export function StudioStoryboardPacingCoachBar({
  pages,
  continuityRisks,
  onShotTagChange,
  onFocusContinuityFilter,
}: StudioStoryboardPacingCoachBarProps): ReactElement | null {
  const [undoSnapshots, setUndoSnapshots] = useState<readonly PreviousShotSnapshot[] | null>(null);

  const metrics = useMemo(() => {
    const tagged = pages.filter((p) => Boolean(p.shotType?.trim() || p.cameraAngle?.trim()));
    const combos = new Set(
      tagged.map((p) => `${p.shotType?.trim() ?? ""}:${p.cameraAngle?.trim() ?? ""}`),
    );
    const untaggedPages = pages.filter((p) => !p.shotType?.trim() && !p.cameraAngle?.trim());
    const varietyPct = tagged.length === 0
      ? 0
      : Math.min(100, Math.round((combos.size / Math.min(pages.length, 5)) * 100));
    return {
      taggedCount: tagged.length,
      untaggedPages,
      varietyPct,
    };
  }, [pages]);

  if (pages.length < 2) return null;

  function handleAutoAssignWebtoonRhythm() {
    if (!onShotTagChange || metrics.untaggedPages.length === 0) return;
    const snapshots: PreviousShotSnapshot[] = metrics.untaggedPages.map((page) => ({
      pageId: page.id,
      shotType: page.shotType,
      cameraAngle: page.cameraAngle,
    }));
    pages.forEach((page, index) => {
      if (page.shotType?.trim() || page.cameraAngle?.trim()) return;
      const isLast = index === pages.length - 1;
      const preset = isLast
        ? WEBTOON_RHYTHM_CYCLE[WEBTOON_RHYTHM_CYCLE.length - 1]!
        : WEBTOON_RHYTHM_CYCLE[index % WEBTOON_RHYTHM_CYCLE.length]!;
      onShotTagChange(page.id, {
        shotType: preset.shotType,
        cameraAngle: preset.cameraAngle,
      });
    });
    setUndoSnapshots(snapshots);
  }

  function handleUndoAutoAssign() {
    if (!onShotTagChange || !undoSnapshots) return;
    for (const snap of undoSnapshots) {
      onShotTagChange(snap.pageId, {
        shotType: snap.shotType ?? "",
        cameraAngle: snap.cameraAngle ?? "",
      });
    }
    setUndoSnapshots(null);
  }

  return (
    <div
      data-testid="storyboard-pacing-coach-bar"
      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-fg-2 [word-break:keep-all]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
          <Film size={13} className="shrink-0 text-accent" aria-hidden="true" />
          세로 스크롤 연출 리듬 코치
        </span>
        <span className="tabular-nums">
          구도 다양성 <strong className="font-semibold text-fg">{metrics.varietyPct}%</strong>
        </span>
        {continuityRisks > 0 ? (
          <button
            type="button"
            onClick={onFocusContinuityFilter}
            className="inline-flex min-h-9 items-center rounded-md border border-warn/40 bg-warn/12 px-2 py-0.5 font-semibold text-warn transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            동일 구도 연속 {continuityRisks}건 점검
          </button>
        ) : (
          <span className="text-fg-3">3페이지 이상 겹치는 단조 구도 없음</span>
        )}
        <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-card/70 px-2 py-0.5 text-[11px] text-fg-3">
          <span>추천 리듬:</span>
          {WEBTOON_RHYTHM_CYCLE.slice(0, 3).map((step, index) => (
            <span
              key={`${step.shotType}-${step.cameraAngle}-${index}`}
              className="inline-flex items-center gap-0.5"
              title={shotTagPlainSummary(step) ?? undefined}
            >
              {index > 0 ? <span aria-hidden="true">→</span> : null}
              <ShotTypeFrameSvg shotId={step.shotType} className="h-4 w-[22px] shrink-0" />
              <CameraAngleDiagramSvg angleId={step.cameraAngle} className="h-4 w-[22px] shrink-0" />
            </span>
          ))}
        </span>
      </div>

      {onShotTagChange ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {metrics.untaggedPages.length > 0 ? (
            <button
              type="button"
              data-testid="storyboard-auto-rhythm-btn"
              onClick={handleAutoAssignWebtoonRhythm}
              className={cn(
                "inline-flex min-h-9 items-center gap-1 rounded-lg border border-accent/45 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              )}
            >
              <Wand2 size={12} aria-hidden="true" />
              미지정 {metrics.untaggedPages.length}컷 표준 샷 리듬 채우기
            </button>
          ) : null}
          {undoSnapshots ? (
            <button
              type="button"
              data-testid="storyboard-auto-rhythm-undo-btn"
              onClick={handleUndoAutoAssign}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw size={12} aria-hidden="true" />
              샷 배정 되돌리기
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
