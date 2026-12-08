/**
 * 모션 웹툰 컷별 대사·BGM 덕킹 엔벨로프(`duckingDb`)·효과음(`sfxCues`) 타임라인 드래그 스크럽 바.
 *
 * - 플레이헤드 드래그 스크럽 + 현재 위치 1.5초 실시간 오디오 슬라이스 미리듣기
 * - BGM 어택·홀드·릴리즈 덕킹 커브 시각화 및 수직 드래그 핸들(`0dB ~ -24dB`, `0.5dB` 단위)
 * - 복수 효과음(`sfxCues`) 핀 수평 드래그·플레이헤드 위치 즉시 추가·개별 삭제
 * - 대사(`dialogues`) 진입 시각(`startOffsetSeconds`) 핀 수평 드래그 정렬
 */

import { MessageSquare, Play, Plus, Sparkles, Square, X } from "lucide-react";
import type { JSX, KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  ENVELOPE_BOTTOM_Y,
  ENVELOPE_SVG_HEIGHT,
  ENVELOPE_SVG_WIDTH,
  ENVELOPE_TOP_Y,
  buildCutDuckingEnvelopeGeometry,
  clampSfxCueAtSeconds,
  moveCutDialogueOffsetAtIndex,
  moveCutSfxCueAtIndex,
  playCutAudioSlicePreview,
  pointerRatioXToCutSeconds,
  pointerRatioYToDuckingDb,
  sampleCutAudioGainAtLocalTime,
  stopCutAudioSlicePreview,
} from "./motion-webtoon-audio-envelope-scrub";
import { clampDuckingDb, type StudioSfxStingerKind } from "./motion-webtoon-ducking-envelope";
import type {
  CutBgmCue,
  DialogueLine,
  MotionCut,
  MotionSfxCue,
} from "./motion-webtoon-model";

export interface MotionWebtoonAudioEnvelopeScrubberProps {
  readonly cut: MotionCut;
  readonly defaultAddSfxKind?: StudioSfxStingerKind;
  readonly onChangeBgm: (nextBgm: CutBgmCue) => void;
  readonly onChangeSfxCues: (nextCues: readonly MotionSfxCue[]) => void;
  readonly onChangeDialogues?: (nextDialogues: readonly DialogueLine[]) => void;
}

type DragTarget =
  | { readonly kind: "playhead" }
  | { readonly kind: "ducking" }
  | { readonly kind: "sfx"; readonly index: number }
  | { readonly kind: "dialogue"; readonly index: number };

function clampPinPercent(ratioX: number): number {
  const pct = ratioX * 100;
  return Math.min(93, Math.max(7, Math.round(pct * 100) / 100));
}

export function MotionWebtoonAudioEnvelopeScrubber(
  props: MotionWebtoonAudioEnvelopeScrubberProps,
): JSX.Element {
  const {
    cut,
    defaultAddSfxKind = "impact",
    onChangeBgm,
    onChangeSfxCues,
    onChangeDialogues,
  } = props;
  const t = useBilingual("motion-webtoon");
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [scrubSeconds, setScrubSeconds] = useState(0);
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const geometry = useMemo(() => buildCutDuckingEnvelopeGeometry(cut), [cut]);
  const clampedScrub = Math.min(geometry.durationSeconds, Math.max(0, scrubSeconds));
  const playheadSample = useMemo(
    () => sampleCutAudioGainAtLocalTime(cut, clampedScrub),
    [cut, clampedScrub],
  );

  useEffect(() => {
    setScrubSeconds((prev) => Math.min(geometry.durationSeconds, Math.max(0, prev)));
  }, [geometry.durationSeconds, cut.id]);

  useEffect(() => {
    return () => {
      stopCutAudioSlicePreview();
    };
  }, []);

  const commitDuckingDb = (nextDb: number) => {
    const clamped = clampDuckingDb(nextDb);
    if (clamped === 0) {
      const { duckingDb: _removed, ...restBgm } = cut.bgm;
      onChangeBgm(restBgm);
      return;
    }
    onChangeBgm({ ...cut.bgm, duckingDb: clamped });
  };

  const resolveStageRatios = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { ratioX: 0, ratioY: 0 };
    const rect = el.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : ENVELOPE_SVG_WIDTH;
    const height = rect.height > 0 ? rect.height : ENVELOPE_SVG_HEIGHT;
    return {
      ratioX: (clientX - rect.left) / width,
      ratioY: (clientY - rect.top) / height,
    };
  };

  const applyDragAtPointer = (target: DragTarget, clientX: number, clientY: number) => {
    const { ratioX, ratioY } = resolveStageRatios(clientX, clientY);
    if (target.kind === "playhead") {
      setScrubSeconds(pointerRatioXToCutSeconds(ratioX, geometry.durationSeconds));
      return;
    }
    if (target.kind === "ducking") {
      commitDuckingDb(pointerRatioYToDuckingDb(ratioY));
      return;
    }
    if (target.kind === "sfx") {
      const nextSec = pointerRatioXToCutSeconds(ratioX, geometry.durationSeconds);
      setScrubSeconds(nextSec);
      onChangeSfxCues(
        moveCutSfxCueAtIndex(cut.sfxCues ?? [], target.index, nextSec, geometry.durationSeconds),
      );
      return;
    }
    if (target.kind === "dialogue" && onChangeDialogues) {
      const nextSec = pointerRatioXToCutSeconds(ratioX, geometry.durationSeconds);
      setScrubSeconds(nextSec);
      onChangeDialogues(
        moveCutDialogueOffsetAtIndex(
          cut.dialogues,
          target.index,
          nextSec,
          geometry.durationSeconds,
        ),
      );
    }
  };

  const startDrag = (target: DragTarget, event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation();
    try {
      stageRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // 합성 이벤트 환경에서는 포인터 캡처 생략 가능
    }
    setDragTarget(target);
    applyDragAtPointer(target, event.clientX, event.clientY);
  };

  const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragTarget) return;
    applyDragAtPointer(dragTarget, event.clientX, event.clientY);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragTarget) return;
    try {
      stageRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // 무시
    }
    setDragTarget(null);
  };

  const handleDuckingKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      commitDuckingDb(geometry.duckingDb - 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      commitDuckingDb(geometry.duckingDb + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      commitDuckingDb(0);
    } else if (event.key === "End") {
      event.preventDefault();
      commitDuckingDb(-24);
    }
  };

  const handleSfxPinKeyDown = (index: number, currentAt: number, event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 0.1 : -0.1;
    const nextAt = clampSfxCueAtSeconds(currentAt + delta, geometry.durationSeconds);
    setScrubSeconds(nextAt);
    onChangeSfxCues(
      moveCutSfxCueAtIndex(cut.sfxCues ?? [], index, nextAt, geometry.durationSeconds),
    );
  };

  const handleDialoguePinKeyDown = (
    index: number,
    currentOffset: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    if (!onChangeDialogues || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 0.1 : -0.1;
    onChangeDialogues(
      moveCutDialogueOffsetAtIndex(
        cut.dialogues,
        index,
        currentOffset + delta,
        geometry.durationSeconds,
      ),
    );
  };

  const handleTogglePreview = async () => {
    if (isPreviewing) {
      stopCutAudioSlicePreview();
      setIsPreviewing(false);
      return;
    }
    setIsPreviewing(true);
    await playCutAudioSlicePreview(cut, clampedScrub, {
      windowSeconds: 1.5,
      onEnded: () => setIsPreviewing(false),
    });
  };

  const handleAddSfxAtPlayhead = () => {
    const nextAt = clampSfxCueAtSeconds(clampedScrub, geometry.durationSeconds);
    const existing = cut.sfxCues ?? [];
    onChangeSfxCues([...existing, { kind: defaultAddSfxKind, atSeconds: nextAt }]);
  };

  const handleRemoveSfxAt = (removeIdx: number) => {
    const existing = cut.sfxCues ?? [];
    onChangeSfxCues(existing.filter((_, idx) => idx !== removeIdx));
  };

  const playheadRatioX =
    geometry.durationSeconds > 0 ? clampedScrub / geometry.durationSeconds : 0;
  const playheadSvgX = Math.round(playheadRatioX * ENVELOPE_SVG_WIDTH * 100) / 100;
  const midGridY = Math.round(((ENVELOPE_TOP_Y + ENVELOPE_BOTTOM_Y) / 2) * 100) / 100;
  const sfxCues = cut.sfxCues ?? [];
  const inWindowDialogues = cut.dialogues
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => Math.max(0, line.startOffsetSeconds) < geometry.durationSeconds);

  return (
    <div
      data-testid="mw-audio-envelope-scrubber"
      className="mt-1 flex min-w-0 flex-col gap-2 rounded-md border border-line bg-panel p-2 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span
          data-testid="mw-envelope-playhead-readout"
          className="font-mono text-xs font-semibold tabular-nums text-fg-2"
        >
          {`${playheadSample.localSeconds.toFixed(2)}s / ${geometry.durationSeconds.toFixed(1)}s · ${
            playheadSample.activeDuckingDb === 0
              ? "0dB"
              : `${playheadSample.activeDuckingDb.toFixed(1)}dB`
          } (${playheadSample.gainPercent}%)`}
        </span>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="mw-envelope-scrub-preview-btn"
            onClick={() => void handleTogglePreview()}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-accent border-accent"
          >
            {isPreviewing ? <Square size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
            <span>
              {isPreviewing
                ? t("미리듣기 정지", "Stop preview")
                : t("현 위치 미리듣기", "Preview slice")}
            </span>
          </button>

          <button
            type="button"
            data-testid="mw-envelope-add-sfx-at-playhead-btn"
            onClick={handleAddSfxAtPlayhead}
            className="mw-btn min-h-11! inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-fg-2"
          >
            <Plus size={12} aria-hidden="true" />
            <span>{t("현 위치 효과음 추가", "Add SFX at playhead")}</span>
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        data-testid="mw-envelope-stage"
        role="group"
        aria-label={t(
          "배경음악 볼륨 자동 조절 및 효과음·대사 위치 조절 바",
          "BGM volume ducking and SFX/dialogue timeline scrubber",
        )}
        onPointerDown={(e) => startDrag({ kind: "playhead" }, e)}
        onPointerMove={handleStagePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="relative h-28 w-full overflow-hidden rounded-md border border-line bg-card touch-none select-none cursor-ew-resize"
      >
        <svg
          viewBox={`0 0 ${ENVELOPE_SVG_WIDTH} ${ENVELOPE_SVG_HEIGHT}`}
          preserveAspectRatio="none"
          className="pointer-events-none h-full w-full"
          aria-hidden="true"
        >
          <line
            x1={0}
            y1={ENVELOPE_TOP_Y}
            x2={ENVELOPE_SVG_WIDTH}
            y2={ENVELOPE_TOP_Y}
            stroke="var(--color-line)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <line
            x1={0}
            y1={midGridY}
            x2={ENVELOPE_SVG_WIDTH}
            y2={midGridY}
            stroke="var(--color-line)"
            strokeDasharray="2 4"
            strokeWidth={1}
          />
          <line
            x1={0}
            y1={ENVELOPE_BOTTOM_Y}
            x2={ENVELOPE_SVG_WIDTH}
            y2={ENVELOPE_BOTTOM_Y}
            stroke="var(--color-line)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          <path
            data-testid="mw-envelope-area-path"
            d={geometry.svgAreaPath}
            fill="var(--color-accent)"
            fillOpacity={0.14}
          />
          <path
            data-testid="mw-envelope-curve-path"
            d={geometry.svgLinePath}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2.2}
          />

          <line
            data-testid="mw-envelope-playhead-line"
            x1={playheadSvgX}
            y1={0}
            x2={playheadSvgX}
            y2={ENVELOPE_SVG_HEIGHT}
            stroke="var(--color-fg)"
            strokeWidth={1.6}
          />
        </svg>

        <span className="pointer-events-none absolute top-1 left-1.5 font-mono text-[10px] text-fg-3">
          0dB
        </span>
        <span className="pointer-events-none absolute bottom-1 left-1.5 font-mono text-[10px] text-fg-3">
          -24dB
        </span>

        {/* 수직 BGM 덕킹 깊이 드래그 핸들 */}
        <button
          type="button"
          data-testid="mw-envelope-ducking-handle"
          aria-label={t(
            `대사 중 배경음악 줄이기 깊이 (${geometry.duckingDb}dB)`,
            `Adjust BGM ducking depth (${geometry.duckingDb}dB)`,
          )}
          onPointerDown={(e) => startDrag({ kind: "ducking" }, e)}
          onKeyDown={handleDuckingKeyDown}
          style={{
            left: `${clampPinPercent(geometry.handleRatioX)}%`,
            top: `${Math.min(82, Math.max(16, Math.round((16 + geometry.handleRatioY * 66) * 100) / 100))}%`,
          }}
          className="absolute z-20 flex min-h-11! min-w-11! -translate-x-1/2 -translate-y-1/2 cursor-ns-resize items-center justify-center bg-transparent p-0"
        >
          <span className="rounded-full border border-accent bg-panel px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-accent shadow-sm">
            {geometry.duckingDb === 0 ? "0dB" : `${geometry.duckingDb}dB`}
          </span>
        </button>

        {/* 효과음(SFX) 스팅어 수평 드래그 핀 */}
        {sfxCues.map((cue, idx) => {
          const ratioX =
            geometry.durationSeconds > 0
              ? Math.max(0, cue.atSeconds) / geometry.durationSeconds
              : 0;
          return (
            <button
              key={`sfx-${idx}-${cue.kind}`}
              type="button"
              data-testid={`mw-envelope-sfx-pin-${idx}`}
              aria-label={t(
                `효과음 ${idx + 1} (${cue.kind}) ${cue.atSeconds.toFixed(2)}초 위치 조절`,
                `Drag SFX ${idx + 1} (${cue.kind}) at ${cue.atSeconds.toFixed(2)}s`,
              )}
              onPointerDown={(e) => startDrag({ kind: "sfx", index: idx }, e)}
              onKeyDown={(e) => handleSfxPinKeyDown(idx, cue.atSeconds, e)}
              style={{
                left: `${clampPinPercent(ratioX)}%`,
                top: "22%",
              }}
              className="absolute z-10 flex min-h-11! min-w-11! -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center bg-transparent p-0"
            >
              <span className="inline-flex items-center gap-0.5 rounded border border-warn bg-panel px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-warn">
                <Sparkles size={10} aria-hidden="true" />
                {cue.atSeconds.toFixed(1)}s
              </span>
            </button>
          );
        })}

        {/* 대사(Dialogue) 진입 오프셋 수평 드래그 핀 */}
        {onChangeDialogues &&
          inWindowDialogues.map(({ line, index }) => {
            const ratioX =
              geometry.durationSeconds > 0
                ? Math.max(0, line.startOffsetSeconds) / geometry.durationSeconds
                : 0;
            return (
              <button
                key={line.id}
                type="button"
                data-testid={`mw-envelope-dialogue-pin-${index}`}
                aria-label={t(
                  `대사 ${index + 1} 시작 시각 ${line.startOffsetSeconds.toFixed(2)}초 조절`,
                  `Drag dialogue ${index + 1} start offset at ${line.startOffsetSeconds.toFixed(2)}s`,
                )}
                onPointerDown={(e) => startDrag({ kind: "dialogue", index }, e)}
                onKeyDown={(e) => handleDialoguePinKeyDown(index, line.startOffsetSeconds, e)}
                style={{
                  left: `${clampPinPercent(ratioX)}%`,
                  top: "78%",
                }}
                className="absolute z-10 flex min-h-11! min-w-11! -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center bg-transparent p-0"
              >
                <span className="inline-flex items-center gap-0.5 rounded border border-line bg-panel px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-fg-2">
                  <MessageSquare size={10} aria-hidden="true" />
                  {`D${index + 1} ${line.startOffsetSeconds.toFixed(1)}s`}
                </span>
              </button>
            );
          })}
      </div>

      {sfxCues.length > 0 && (
        <div
          data-testid="mw-envelope-sfx-chip-list"
          className="flex flex-wrap items-center gap-1"
        >
          {sfxCues.map((cue, idx) => (
            <button
              key={`chip-${idx}-${cue.kind}-${cue.atSeconds}`}
              type="button"
              data-testid={`mw-envelope-remove-sfx-${idx}`}
              onClick={() => handleRemoveSfxAt(idx)}
              aria-label={t(
                `효과음 ${cue.kind} (${cue.atSeconds.toFixed(2)}초) 삭제`,
                `Remove SFX ${cue.kind} at ${cue.atSeconds.toFixed(2)}s`,
              )}
              className="mw-btn min-h-11! inline-flex items-center gap-1 px-2 font-mono text-xs tabular-nums text-fg-2"
            >
              <span>{`${cue.kind}@${cue.atSeconds.toFixed(2)}s`}</span>
              <X size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
