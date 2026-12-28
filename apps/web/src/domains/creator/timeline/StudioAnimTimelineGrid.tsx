import { Eye, EyeOff, Lock, Plus } from "lucide-react";
import { Fragment } from "react";

import {
  FRAME_COL_PX,
  LABEL_COL_PX,
  ROW_H_PX,
  type StudioAnimTimelineRow,
} from "./anim-timeline-helpers";
import {
  resolveTrackFrameAt,
  trackKeyframeIndexOf,
  type AnimationTimelineDoc,
} from "./anim-tracks";

import { resolveJosa } from "@/shared/lib/resolve-josa";
import { cn } from "@/shared/lib/utils";

export function StudioAnimTimelineGrid({
  doc,
  rows,
  playhead,
  focusedTrackId,
  onScrub,
  onFocusTrack,
  onAddKeyframe,
  onRemoveKeyframe,
  onMoveKeyframe,
}: {
  readonly doc: AnimationTimelineDoc;
  readonly rows: readonly StudioAnimTimelineRow[];
  readonly playhead: number;
  readonly focusedTrackId: string | null;
  readonly onScrub: (frameIndex: number) => void;
  readonly onFocusTrack: (trackId: string | null) => void;
  readonly onAddKeyframe: (trackId: string) => void;
  readonly onRemoveKeyframe: (trackId: string, frameIndex: number) => void;
  readonly onMoveKeyframe: (trackId: string, fromFrameIndex: number, toFrameIndex: number) => void;
}) {
  return (
    <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: "16rem" }}>
      <div
        className="grid w-max"
        style={{ gridTemplateColumns: `${LABEL_COL_PX}px repeat(${doc.frameCount}, ${FRAME_COL_PX}px)` }}
      >
        {/* 코너(라벨 열 헤더) */}
        <div
          className="sticky left-0 top-0 z-20 border-b border-r border-line bg-panel"
          style={{ height: ROW_H_PX }}
        />
        {/* 프레임 눈금자 — 5프레임마다 숫자, 클릭하면 그 프레임으로 스크럽 */}
        {Array.from({ length: doc.frameCount }, (_, col) => (
          <button
            key={`ruler-${col}`}
            type="button"
            onClick={() => onScrub(col)}
            aria-label={resolveJosa`프레임 ${col + 1}(으)로 이동`}
            title={resolveJosa`프레임 ${col + 1}(으)로 이동`}
            className="sticky top-0 z-10 flex items-center justify-center border-b border-r border-line/50 bg-panel text-xs tabular-nums text-fg-3 hover:bg-raised"
            style={{ height: ROW_H_PX }}
          >
            {col === 0 || col === doc.frameCount - 1 || (col + 1) % 5 === 0 ? col + 1 : ""}
          </button>
        ))}

        {rows.map((row) => {
          const track = doc.tracks[row.id] ?? [];
          const isFocused = row.id === focusedTrackId;
          return (
            <Fragment key={row.id}>
              {/* 라벨 열 */}
              <button
                type="button"
                onClick={() => onFocusTrack(isFocused ? null : row.id)}
                title={`${row.hidden ? "(숨김) " : ""}${row.locked ? "(잠김) " : ""}${row.label}${
                  row.eligible ? "" : " (이미지 레이어만 트랙을 만들 수 있어요)"
                }`}
                className={cn(
                  "sticky left-0 z-10 flex items-center gap-1.5 truncate border-b border-r border-line bg-panel px-2 text-left text-xs transition-colors",
                  isFocused ? "bg-accent-soft/50 font-semibold text-fg" : "text-fg-2 hover:bg-raised",
                  !row.eligible && "opacity-50",
                )}
                style={{ height: ROW_H_PX }}
              >
                {row.hidden
                  ? <EyeOff size={11} className="shrink-0 text-fg-3" aria-hidden />
                  : <Eye size={11} className="shrink-0 text-fg-3/60" aria-hidden />}
                {row.locked && <Lock size={10} className="shrink-0 text-fg-3" aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
              </button>

              {/* 프레임 칼럼들 */}
              {Array.from({ length: doc.frameCount }, (_, col) => {
                const kfPos = trackKeyframeIndexOf(track, col);
                const isKeyframe = kfPos !== -1;
                const heldFrame = resolveTrackFrameAt(track, col);
                const isHeldOnly = heldFrame !== null && !isKeyframe;
                const isEmpty = heldFrame === null;
                const isPlayheadCol = col === playhead;
                const canEdit = row.eligible && !row.locked;
                const showGhostAdd = isEmpty && canEdit && isPlayheadCol;

                const cellSuffix = isKeyframe
                  ? `프레임 ${col + 1} 키프레임. 더블클릭이나 우클릭으로 지우고, 드래그로 옮겨요`
                  : `프레임 ${col + 1}${showGhostAdd ? " — 여기에 키프레임 추가" : ""}`;

                return (
                  <div
                    key={col}
                    role="button"
                    tabIndex={0}
                    aria-label={`${row.label} ${cellSuffix}`}
                    onClick={() => onScrub(col)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      onScrub(col);
                    }}
                    onDoubleClick={() => {
                      if (isKeyframe && canEdit) onRemoveKeyframe(row.id, col);
                    }}
                    onContextMenu={(e) => {
                      if (!isKeyframe || !canEdit) return;
                      e.preventDefault();
                      onRemoveKeyframe(row.id, col);
                    }}
                    onDragOver={(e) => {
                      if (canEdit) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      if (!canEdit) return;
                      e.preventDefault();
                      // payload는 "trackId::frameIndex" — 다른 트랙(행)에서 시작된 드래그를
                      // 이 행에 놓으면 무시한다.
                      const raw = e.dataTransfer.getData("text/plain");
                      const sepIdx = raw.lastIndexOf("::");
                      if (sepIdx === -1) return;
                      const sourceTrackId = raw.slice(0, sepIdx);
                      if (sourceTrackId !== row.id) return;
                      const from = Number(raw.slice(sepIdx + 2));
                      if (Number.isFinite(from)) onMoveKeyframe(row.id, from, col);
                    }}
                    title={cellSuffix}
                    className={cn(
                      "group relative flex items-center justify-center border-b border-r border-line/30",
                      !row.eligible && "opacity-40",
                      isPlayheadCol ? "bg-accent-soft/20" : "hover:bg-raised/60",
                    )}
                    style={{ height: ROW_H_PX }}
                  >
                    {isHeldOnly && <span aria-hidden className="h-px w-full bg-line-strong/70" />}
                    {isKeyframe && (
                      <button
                        type="button"
                        draggable={canEdit}
                        onDragStart={(e) => {
                          if (!canEdit) return;
                          e.dataTransfer.setData("text/plain", `${row.id}::${col}`);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onScrub(col);
                          onFocusTrack(row.id);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (canEdit) onRemoveKeyframe(row.id, col);
                        }}
                        onKeyDown={(e) => {
                          if (!canEdit || (e.key !== "Delete" && e.key !== "Backspace")) return;
                          e.preventDefault();
                          e.stopPropagation();
                          onRemoveKeyframe(row.id, col);
                        }}
                        aria-label={`${row.label} 프레임 ${col + 1} 키프레임. 클릭하면 선택하고, 더블클릭이나 Delete로 지우고, 드래그로 옮겨요`}
                        className={cn(
                          "size-2.5 rounded-full border border-line-strong/60 bg-accent",
                          canEdit ? "cursor-grab active:cursor-grabbing" : "cursor-default",
                        )}
                      />
                    )}
                    {showGhostAdd && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddKeyframe(row.id);
                        }}
                        aria-label={`${row.label} 프레임 ${col + 1}에 키프레임 추가`}
                        className="absolute inset-0 hidden items-center justify-center text-fg-3 hover:text-accent group-hover:flex"
                      >
                        <Plus size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </Fragment>
          );
        })}

        {/* 재생헤드 세로선 — grid-column/row 배치로 스크롤 컨테이너 안에서 함께 스크롤된다. */}
        <div
          aria-hidden
          className="pointer-events-none z-10 w-px justify-self-center bg-accent"
          style={{ gridColumn: playhead + 2, gridRow: `1 / span ${rows.length + 1}` }}
        />
      </div>
    </div>
  );
}
