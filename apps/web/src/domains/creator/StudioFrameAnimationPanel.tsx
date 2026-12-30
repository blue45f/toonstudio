/**
 * StudioFrameAnimationPanel — 선택한 이미지 셀을 프레임별로 그려 플립북 애니메이션으로 만드는
 * 자체완결 플로팅 패널(StudioHistoryPanel/StudioMotionExportPanel과 같은 층위). 프레임 배열
 * 자체는 studio-frame-animation(순수)이 소유하고, 이 패널은 그 함수들을 호출해 새 배열/설정을
 * 만들어 상위(StudioPage)로 올려보내기만 한다 — 로컬 상태는 재생 미리보기·내보내기 진행 상태뿐.
 * 어니언스키닝 실제 렌더(캔버스)는 StudioPage 몫이라 이 패널은 설정값만 컨트롤한다.
 */
import { ChevronLeft, ChevronRight, Copy, Download, Film, Ghost, Pause, Play, Trash2, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { downloadBlob } from "./export/studio-export";
import {
  FRAME_ANIM_EXPORT_SCALE_PRESETS,
  FRAME_ANIM_LOOP_COUNT_PRESETS,
  frameAnimMediaFileName,
  frameAnimationExportFileName,
  isFrameAnimMediaExportSupported,
  isMotionExportCancelled,
  isMotionExportSupported,
  loadMotionCutImages,
  planFrameAnimationExport,
  resolveStudioMotionExportErrorFromCause,
  startFrameAnimMediaExport,
  startFrameAnimationExport,
  type FrameAnimMediaProgress,
  type GifDitherMode,
  type MotionExportProgress,
} from "./export/studio-frame-animation-export";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";
import { frozenStatus4Text } from "./studio-media-poser-status-i18n";
import { PANEL_LABEL_ROW, StudioSliderRow, StudioToggleChip } from "./studio-panel-ui";
import {
  StudioFrameAnimExportForm,
  StudioFrameAnimFilmstrip,
} from "./timeline/StudioFrameAnimSubsections";
import {
  DEFAULT_FRAME_FPS,
  MAX_ANIM_FRAMES,
  MAX_FRAME_FPS,
  MIN_FRAME_FPS,
  clampFrameIndex,
  duplicateFrame,
  frameDurationsMs,
  frameIndexAtElapsed,
  frameIndexOf,
  normalizeFrameFps,
  removeFrame,
  reorderFrame,
  setFrameDuration,
} from "./timeline/frame-animation";
import { confirmStudioDestructiveAction } from "./workspace/destructive-action-preview";
import { studioRemoveFrameAnimationRequest } from "./workspace/destructive-command-catalog";

import type {
  StudioFrameAnimAnchorEl,
  StudioFrameAnimExportFormat,
  StudioFrameAnimationPanelProps,
} from "./timeline/frame-animation-panel-helpers";
import type { ReactElement } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export type { StudioFrameAnimAnchorEl, StudioFrameAnimationPanelProps };

export function StudioFrameAnimationPanel({
  element,
  children,
  title,
  onClose,
  onFramesChange,
  onSettingsChange,
  onActiveFrameChange,
  onCaptureFrame,
  captureDisabledReason,
  onRemoveAnimation,
  onionSkin,
  onOnionSkinChange,
}: StudioFrameAnimationPanelProps): ReactElement {
  const frames = element.frames ?? [];
  const fps = normalizeFrameFps(element.frameFps ?? DEFAULT_FRAME_FPS);
  const loop = element.frameLoop ?? true;
  const activeIndex = clampFrameIndex(frames, frameIndexOf(frames, element.activeFrameId));
  const activeFrame = frames[activeIndex];

  const bt = useBilingual("StudioFrameAnimationPanel");
  // 재생 중에는 패널의 그림만 바꾼다. 멈추거나 썸네일을 선택할 때 탐색을 한 번만 기록한다.
  const [previewFrameId, setPreviewFrameId] = useState<string | null>(null);
  const playing = previewFrameId !== null;
  const previewIndex = frameIndexOf(frames, previewFrameId);
  const highlightIndex = previewIndex < 0 ? activeIndex : previewIndex;
  const shown = frames[highlightIndex];
  function selectFrame(id?: string) {
    setPreviewFrameId(null);
    if (id && id !== activeFrame?.id && frames.some(frame => frame.id === id)) onActiveFrameChange(id);
  }
  const finishPlayback = useEffectEvent(selectFrame);

  useEffect(() => {
    if (!playing) return;
    const activeFrames = element.frames ?? [];
    if (activeFrames.length < 2) {
      setPreviewFrameId(null);
      return;
    }
    const durations = frameDurationsMs(activeFrames, fps);
    const total = durations.reduce((sum, d) => sum + d, 0);
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const elapsed = performance.now() - start;
      if (!loop && elapsed >= total) {
        finishPlayback(activeFrames.at(-1)?.id);
        return;
      }
      const idx = frameIndexAtElapsed(durations, elapsed, loop);
      setPreviewFrameId(activeFrames[idx]?.id ?? null);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, element.frames, fps, loop]);

  // Esc 로 닫기 — 입력 필드 안의 Esc 는 각 필드의 몫(StudioHistoryPanel과 동일 규약).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) {
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pauseToEdit = playing ? bt("정지하면 지금 보는 프레임을 편집할 수 있어요.", "Pause to edit the frame on screen.") : undefined;
  const atCap = frames.length >= MAX_ANIM_FRAMES;
  const captureReason = pauseToEdit ?? captureDisabledReason ?? (atCap ? frozenStatus4Text("studio.frozenStatus4.frame.frameCap", { max: MAX_ANIM_FRAMES }, "프레임은 최대 {max}장까지 만들 수 있어요.") : null);
  const playbackDisabledReason =
    frames.length < 2 ? frozenStatus4Text("studio.frozenStatus4.frame.playNeedsFrames", "재생하려면 프레임이 2장 이상 필요해요.") : undefined;
  const previousFrameDisabledReason = pauseToEdit ?? (activeIndex === 0 ? frozenStatus4Text("studio.frozenStatus4.frame.firstFrame", "이미 첫 번째 프레임이에요.") : undefined);
  const duplicateFrameDisabledReason = pauseToEdit ?? (atCap
    ? frozenStatus4Text("studio.frozenStatus4.frame.frameCap", { max: MAX_ANIM_FRAMES }, "프레임은 최대 {max}장까지 만들 수 있어요.")
    : undefined);
  const deleteFrameDisabledReason = pauseToEdit ?? (
    frames.length <= 1 ? frozenStatus4Text("studio.frozenStatus4.frame.keepOneFrame", "애니메이션을 유지하려면 프레임이 최소 1장 필요해요.") : undefined);
  const nextFrameDisabledReason = pauseToEdit ?? (
    activeIndex === frames.length - 1 ? frozenStatus4Text("studio.frozenStatus4.frame.lastFrame", "이미 마지막 프레임이에요.") : undefined);

  function deleteActiveFrame() {
    if (!activeFrame) return;
    const next = removeFrame(frames, activeFrame.id);
    onFramesChange(next);
    const fallback = next[Math.min(activeIndex, next.length - 1)];
    if (fallback) onActiveFrameChange(fallback.id);
  }

  // ── 내보내기(WebM · GIF · APNG) — StudioMotionExportPanel과 동일한 아코디언 패턴 미러 ──
  const [exportOpen, setExportOpen] = useState(false);
  const [format, setFormat] = useState<StudioFrameAnimExportFormat>("webm");
  const [scaleId, setScaleId] = useState<string>(FRAME_ANIM_EXPORT_SCALE_PRESETS[1].id);
  const [loopId, setLoopId] = useState<string>(FRAME_ANIM_LOOP_COUNT_PRESETS[0].id);
  const [background, setBackground] = useState("#ffffff");
  const [transparentBg, setTransparentBg] = useState(false);
  const [ditherId, setDitherId] = useState<GifDitherMode>("none");
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<MotionExportProgress | null>(null);
  const [mediaProgress, setMediaProgress] = useState<FrameAnimMediaProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const handleRef = useRef<{ cancel(): void } | null>(null);

  useEffect(() => {
    return () => {
      handleRef.current?.cancel();
      handleRef.current = null;
    };
  }, []);

  const webmSupported = isMotionExportSupported();
  const mediaSupported = isFrameAnimMediaExportSupported();
  const supported = format === "webm" ? webmSupported : mediaSupported;
  const scale = FRAME_ANIM_EXPORT_SCALE_PRESETS.find((s) => s.id === scaleId) ?? FRAME_ANIM_EXPORT_SCALE_PRESETS[1];
  const loopPreset = FRAME_ANIM_LOOP_COUNT_PRESETS.find((l) => l.id === loopId) ?? FRAME_ANIM_LOOP_COUNT_PRESETS[0];
  const plan = planFrameAnimationExport(element.width, element.height, frames, fps, {
    pixelRatio: scale.pixelRatio,
    loopCount: loopPreset.loopCount,
    background,
  });
  const exporting = preparing || progress != null || mediaProgress != null;

  async function exportAnimation() {
    if (exporting || !supported || frames.length < 2) return;
    setError(null);
    setDoneMsg(null);
    setPreparing(true);
    try {
      const images = await loadMotionCutImages(frames.map((f) => f.src));
      if (format === "webm") {
        const handle = startFrameAnimationExport({
          plan,
          images,
          background,
          onProgress: (p) => setProgress(p),
        });
        handleRef.current = handle;
        setPreparing(false);
        const result = await handle.done;
        downloadBlob(result.blob, frameAnimationExportFileName(title));
        setDoneMsg(frozenStatus4Text("studio.frozenStatus4.frame.savedVideo", "애니메이션 영상을 저장했어요."));
      } else {
        const mediaFormat = format;
        const handle = startFrameAnimMediaExport({
          format: mediaFormat,
          width: plan.width,
          height: plan.height,
          frameDurations: plan.frameDurations,
          images,
          background: transparentBg ? null : background,
          dither: ditherId,
          onProgress: (p) => setMediaProgress(p),
        });
        handleRef.current = handle;
        setPreparing(false);
        const result = await handle.done;
        downloadBlob(result.blob, frameAnimMediaFileName(title, mediaFormat));
        setDoneMsg(mediaFormat === "gif" ? frozenStatus4Text("studio.frozenStatus4.frame.savedGif", "GIF 애니메이션을 저장했어요.") : mediaFormat === "webp" ? "WebP 애니메이션을 저장했어요." : frozenStatus4Text("studio.frozenStatus4.frame.savedApng", "APNG 애니메이션을 저장했어요."));
      }
    } catch (err) {
      if (!isMotionExportCancelled(err)) {
        setError(resolveStudioMotionExportErrorFromCause(err) ?? (err instanceof Error ? err.message : frozenStatus4Text("studio.frozenStatus4.frame.exportFailed", "애니메이션을 내보내지 못했어요.")));
      }
    } finally {
      handleRef.current = null;
      setPreparing(false);
      setProgress(null);
      setMediaProgress(null);
    }
  }

  const progressPct = Math.round((mediaProgress?.ratio ?? progress?.ratio ?? 0) * 100);
  const mediaStatusLabel =
    mediaProgress == null
      ? null
      : mediaProgress.phase === "render"
        ? frozenStatus4Text("studio.frozenStatus4.frame.progressDrawing", "프레임 그리는 중…")
        : mediaProgress.phase === "quantize"
          ? frozenStatus4Text("studio.frozenStatus4.frame.progressPalette", "색상 팔레트 계산 중…")
          : mediaProgress.phase === "assemble"
            ? frozenStatus4Text("studio.frozenStatus4.frame.progressAssemblingApng", "APNG 조립 중…")
            : frozenStatus4Text("studio.frozenStatus4.frame.progressEncodingGif", "GIF 인코딩 중…");
  const statusLabel = preparing
    ? frozenStatus4Text("studio.frozenStatus4.frame.progressPreparing", "프레임 이미지 준비 중…")
    : mediaStatusLabel ??
      (progress?.phase === "finalize" ? frozenStatus4Text("studio.frozenStatus4.frame.progressFinalizing", "영상 파일 생성 중…") : frozenStatus4Text("studio.frozenStatus4.frame.progressRecording", "녹화 중…"));

  return (
    <section
      data-studio-frame-animation=""
      aria-label="프레임 애니메이션"
      className="absolute right-3 top-3 z-40 flex max-h-[calc(100%-5rem)] w-[min(19rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-xl"
    >
      {/* 헤더 */}
      <div className="flex items-center justify-between gap-2 border-b border-line/60 px-3 py-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
          <ActionIcon icon={Film} glyph="animation" size={22} className="shrink-0" />
          프레임 애니메이션
          <span className="font-medium text-fg-3">{frames.length}장</span>
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="프레임 애니메이션 패널 닫기"
          className="grid size-11 place-items-center rounded-lg border border-line text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        {frames.length === 0 && (
          <p className="text-xs leading-relaxed text-fg-3" role="status">
            아래 버튼으로 현재 그림을 첫 프레임으로 캡처해 애니메이션을 시작하세요.
          </p>
        )}
        {shown && (
          <div className="space-y-2">
            <div className="relative overflow-hidden rounded-xl border border-line bg-canvas">
              <img src={shown.src} alt={bt("프레임 미리보기", "Frame preview")} draggable={false}
                className="h-[clamp(5rem,18dvh,10rem)] w-full object-contain" />
              <span className="absolute bottom-1.5 right-1.5 rounded-md border border-line bg-panel px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg">
                {highlightIndex + 1} / {frames.length}
              </span>
            </div>
            <div className="grid grid-cols-2 items-stretch gap-2">
              <StudioToolHintTarget
                className="w-full"
                disabled={Boolean(playbackDisabledReason)}
                unavailableReason={playbackDisabledReason}
                preferredSide="left"
                hint={playing ? {
                  id: "frame-playback-pause",
                  title: "프레임 애니메이션 정지",
                  description: "플립북 미리보기를 멈추고 재생헤드를 지금 보고 있는 프레임에 둬요.",
                  preview: "frame-playback",
                  previewVariant: "pause",
                  tip: "정지한 프레임에서 그림이나 개별 표시 시간을 바로 다듬을 수 있어요.",
                } : {
                  id: "frame-playback",
                  title: "프레임 애니메이션 재생",
                  description: "필름스트립을 프레임별 시간과 FPS 설정에 맞춰 플립북처럼 미리 재생해요.",
                  preview: "frame-playback",
                  previewVariant: "play",
                  tip: "각 프레임에 개별 시간을 입력하면 강조할 동작만 더 오래 보여줄 수 있어요.",
                }}
              >
                <button
                  type="button"
                  aria-label={playing ? bt("프레임 애니메이션 정지", "Pause frame animation") : bt("프레임 애니메이션 재생", "Play frame animation")}
                  onClick={() => playing ? selectFrame(shown.id) : setPreviewFrameId(frames[0]?.id ?? null)}
                  disabled={Boolean(playbackDisabledReason)}
                  className={cn(buttonClass({ size: "sm", variant: "solid" }), "min-h-11 w-full gap-1.5")}
                >
                  {playing ? <Pause size={13} /> : <Play size={13} />}
                  {playing ? bt("정지", "Pause") : bt("재생", "Play")}
                </button>
              </StudioToolHintTarget>
              <StudioToggleChip className="min-h-11" active={loop} onClick={() => onSettingsChange({ frameLoop: !loop })} title="반복 재생 켜기/끄기">
                반복 재생
              </StudioToggleChip>
            </div>
            <StudioFrameAnimFilmstrip frames={frames} highlightId={shown.id} onActiveFrameChange={selectFrame} />
          </div>
        )}

        {activeFrame ? (
          <div
            role="toolbar"
            aria-label={`선택 프레임 ${highlightIndex + 1} 작업`}
            className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-card/45 p-1"
          >
            <StudioToolHintTarget
              className="w-full"
              disabled={Boolean(previousFrameDisabledReason)}
              unavailableReason={previousFrameDisabledReason}
              preferredSide="bottom"
              hint={{
                id: "frame-reorder-previous",
                title: "프레임을 앞으로 이동",
                description: "선택한 프레임을 필름스트립에서 한 칸 앞으로 옮겨 재생 순서를 바꿔요.",
                preview: "frame-reorder",
              }}
            >
              <button
                type="button"
                aria-label="프레임을 앞으로 이동"
                onClick={() => onFramesChange(reorderFrame(frames, activeFrame.id, activeIndex - 1))}
                disabled={Boolean(previousFrameDisabledReason)}
                className="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-35"
              >
                <ChevronLeft size={14} aria-hidden />
                앞으로
              </button>
            </StudioToolHintTarget>
            <StudioToolHintTarget
              className="w-full"
              disabled={Boolean(duplicateFrameDisabledReason)}
              unavailableReason={duplicateFrameDisabledReason}
              preferredSide="bottom"
              hint={{
                id: "frame-duplicate",
                title: "프레임 복제",
                description: "선택한 프레임을 바로 다음 칸에 복제해 이어지는 동작을 빠르게 만들어요.",
                preview: "frame-duplicate",
              }}
            >
              <button
                type="button"
                aria-label="프레임 복제"
                onClick={() => onFramesChange(duplicateFrame(frames, activeFrame.id, crypto.randomUUID()))}
                disabled={Boolean(duplicateFrameDisabledReason)}
                className="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-35"
              >
                <ActionIcon icon={Copy} glyph="duplicate" size={18} />
                복제
              </button>
            </StudioToolHintTarget>
            <StudioToolHintTarget
              className="w-full"
              disabled={Boolean(deleteFrameDisabledReason)}
              unavailableReason={deleteFrameDisabledReason}
              preferredSide="bottom"
              hint={{
                id: "frame-delete",
                title: "프레임 삭제",
                description: "선택한 프레임을 애니메이션에서 빼고 이웃한 프레임으로 이동해요.",
                preview: "frame-delete",
              }}
            >
              <button
                type="button"
                aria-label="프레임 삭제"
                onClick={deleteActiveFrame}
                disabled={Boolean(deleteFrameDisabledReason)}
                className="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold text-bad transition-colors hover:bg-bad/10 disabled:opacity-35"
              >
                <ActionIcon icon={Trash2} glyph="trash" size={18} />
                삭제
              </button>
            </StudioToolHintTarget>
            <StudioToolHintTarget
              className="w-full"
              disabled={Boolean(nextFrameDisabledReason)}
              unavailableReason={nextFrameDisabledReason}
              preferredSide="bottom"
              hint={{
                id: "frame-reorder-next",
                title: "프레임을 뒤로 이동",
                description: "선택한 프레임을 필름스트립에서 한 칸 뒤로 옮겨 재생 순서를 바꿔요.",
                preview: "frame-reorder",
              }}
            >
              <button
                type="button"
                aria-label="프레임을 뒤로 이동"
                onClick={() => onFramesChange(reorderFrame(frames, activeFrame.id, activeIndex + 1))}
                disabled={Boolean(nextFrameDisabledReason)}
                className="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-35"
              >
                <ChevronRight size={14} aria-hidden />
                뒤로
              </button>
            </StudioToolHintTarget>
          </div>
        ) : null}

        {/* 캡처 버튼 — 프레임이 없어도 항상 보여야 첫 프레임을 만들 수 있다. */}
        <div className="space-y-1">
          <StudioToolHintTarget
            className="w-full"
            disabled={Boolean(captureReason)}
            unavailableReason={captureReason ?? undefined}
            preferredSide="left"
            hint={{
              id: "frame-capture",
              title: "현재 그림을 새 프레임으로 캡처",
              description: "캔버스의 지금 모습을 래스터 프레임으로 저장해 필름스트립 끝에 추가해요.",
              preview: "frame-capture",
              tip: "새 프레임에서 그림을 조금씩 바꾸고 다시 캡처하면 자연스러운 플립북 동작이 돼요.",
            }}
          >
            <button
              type="button"
              onClick={onCaptureFrame}
              disabled={Boolean(captureReason)}
              className={cn(buttonClass({ size: "sm", variant: "solid" }), "w-full gap-1.5")}
            >
              <Film size={13} />
              현재 그림을 새 프레임으로 캡처
            </button>
          </StudioToolHintTarget>
          {captureReason && (
            <p className="text-xs text-fg-3" role="status">
              {captureReason}
            </p>
          )}
        </div>

        {frames.length > 0 && (
          <>
            {/* 프레임 개별 시간 */}
            {activeFrame && (
              <label className={PANEL_LABEL_ROW}>
                이 프레임만 다르게 (ms)
                <input
                  type="number"
                  min={16}
                  max={60000}
                  step={10}
                  disabled={playing}
                  value={shown?.durationMs ?? ""}
                  placeholder={`${Math.round(1000 / fps)}`}
                  onChange={(e) => {
                    const raw = e.target.value;
                    onFramesChange(setFrameDuration(frames, activeFrame.id, raw === "" ? null : Number(raw)));
                  }}
                  className="min-h-11 w-20 rounded-md border border-line bg-canvas px-2 py-1 text-right text-xs text-fg outline-none focus:border-accent/50"
                />
              </label>
            )}

            {/* 재생 속도 */}
            <div className="space-y-1.5 border-t border-line/60 pt-2">
              <StudioSliderRow
                label="재생 속도 (fps)"
                min={MIN_FRAME_FPS}
                max={MAX_FRAME_FPS}
                step={1}
                value={fps}
                onChange={(next) => onSettingsChange({ frameFps: next })}
                readout={`${fps}`}
              />
            </div>

            {/* 소리와 함께 재생하는 도구는 미리보기와 동시에 실행하지 않는다. */}
            {children && (playing ? (
              <p className="text-xs text-fg-2">{pauseToEdit}</p>
            ) : children)}

            {/* 어니언스키닝 */}
            <div className="space-y-1.5 border-t border-line/60 pt-2">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                  <Ghost size={12} aria-hidden />
                  어니언스키닝 · 앞뒤 그림 비춰 보기
                </p>
                <svg viewBox="0 0 56 26" fill="none" aria-hidden="true" className="h-6 w-14 shrink-0 text-fg">
                  <circle cx="17" cy="13" r="6" fill="var(--color-bad)" fillOpacity="0.22" stroke="var(--color-bad)" strokeOpacity="0.65" strokeDasharray="2 1.5" strokeWidth="1" />
                  <circle cx="39" cy="13" r="6" fill="var(--color-cool)" fillOpacity="0.22" stroke="var(--color-cool)" strokeOpacity="0.65" strokeDasharray="2 1.5" strokeWidth="1" />
                  <circle cx="28" cy="13" r="6.5" fill="var(--color-accent)" fillOpacity="0.28" stroke="var(--color-accent)" strokeWidth="1.5" />
                </svg>
              </div>
              <StudioToolHintTarget
                preferredSide="left"
                hint={{
                  id: "frame-onion-skin",
                  title: "어니언스키닝",
                  description: "현재 프레임 앞뒤 그림을 반투명하게 겹쳐 보며 포즈와 선이 움직이는 간격을 맞춰요.",
                  preview: "onion-skin",
                  tip: "가까운 프레임 한 장부터 켜고 동작 간격을 잡은 뒤 필요할 때만 범위를 늘려보세요.",
                }}
              >
                <StudioToggleChip
                  active={onionSkin.enabled}
                  onClick={() => onOnionSkinChange({ ...onionSkin, enabled: !onionSkin.enabled })}
                >
                  어니언스키닝 사용
                </StudioToggleChip>
              </StudioToolHintTarget>
              {onionSkin.enabled && (
                <>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "frame-onion-prev-count",
                      title: "이전 프레임 수",
                      description: "현재 프레임보다 앞선 그림을 최대 3장까지 겹쳐 보여 줘요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="이전 프레임 수"
                      min={0}
                      max={3}
                      step={1}
                      value={onionSkin.prevCount}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, prevCount: next })}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "frame-onion-next-count",
                      title: "다음 프레임 수",
                      description: "현재 프레임보다 뒤에 있는 그림을 최대 3장까지 겹쳐 보여 줘요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="다음 프레임 수"
                      min={0}
                      max={3}
                      step={1}
                      value={onionSkin.nextCount}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, nextCount: next })}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "frame-onion-opacity",
                      title: "어니언스킨 잔상 진하기",
                      description: "앞뒤 그림이 현재 프레임을 가리지 않게 겹침 강도를 조절해요.",
                      preview: "onion-skin",
                    }}
                  >
                    <StudioSliderRow
                      label="잔상 진하기"
                      min={0.1}
                      max={0.8}
                      step={0.05}
                      value={onionSkin.opacity}
                      onChange={(next) => onOnionSkinChange({ ...onionSkin, opacity: next })}
                      readout={`${Math.round(onionSkin.opacity * 100)}%`}
                    />
                  </StudioToolHintTarget>
                  <StudioToolHintTarget
                    className="w-full [&>*]:w-full"
                    preferredSide="left"
                    hint={{
                      id: "frame-onion-tint",
                      title: "앞뒤 프레임 색 구분",
                      description: "이전 그림은 빨강, 다음 그림은 파랑으로 표시해 시간 방향을 구분해요.",
                      preview: "onion-skin",
                    }}
                  >
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-2">
                      <input
                        type="checkbox"
                        checked={onionSkin.tint}
                        onChange={(e) => onOnionSkinChange({ ...onionSkin, tint: e.target.checked })}
                        className="size-3.5 cursor-pointer accent-[var(--color-accent)]"
                      />
                      색으로 구분 (이전=빨강 · 다음=파랑)
                    </label>
                  </StudioToolHintTarget>
                </>
              )}
            </div>

            {/* 내보내기(WebM · GIF · APNG) */}
            <div className="rounded-xl border border-line bg-card/50">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                aria-expanded={exportOpen}
                className="flex min-h-11 w-full items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-fg-2 transition-colors hover:text-fg"
              >
                <Download size={13} className="text-accent" />
                애니메이션 내보내기 (WebM · GIF · APNG)
              </button>
              {exportOpen &&
                (frames.length < 2 ? (
                  <p className="border-t border-line px-2.5 py-2 text-xs text-fg-3">
                    {frozenStatus4Text("studio.frozenStatus4.frame.exportNeedsFrames", "프레임이 2장 이상일 때 애니메이션을 내보낼 수 있어요.")}
                  </p>
                ) : (
                  <StudioFrameAnimExportForm
                    format={format}
                    onFormatChange={setFormat}
                    scaleId={scaleId}
                    onScaleIdChange={setScaleId}
                    loopId={loopId}
                    onLoopIdChange={setLoopId}
                    ditherId={ditherId}
                    onDitherIdChange={setDitherId}
                    transparentBg={transparentBg}
                    onTransparentBgChange={setTransparentBg}
                    background={background}
                    onBackgroundChange={setBackground}
                    durationSec={plan.durationSec}
                    loopDurationMs={plan.loopDurationMs}
                    exporting={exporting}
                    preparing={preparing}
                    supported={supported}
                    progressPct={progressPct}
                    statusLabel={statusLabel}
                    unsupportedNotice={(
                      <>
                        {format === "webm" && !webmSupported && (
                          <p className="text-xs text-bad">
                            {frozenStatus4Text("studio.frozenStatus4.frame.webmUnsupported", "이 브라우저는 영상 녹화(MediaRecorder/WebM)를 지원하지 않아요. GIF나 APNG 포맷을 선택하면 계속 내보낼 수 있어요.")}
                          </p>
                        )}
                        {format !== "webm" && !mediaSupported && (
                          <p className="text-xs text-bad">
                            {frozenStatus4Text("studio.frozenStatus4.frame.canvasExportUnsupported", "이 브라우저는 캔버스 이미지 내보내기를 지원하지 않아요. 크롬·엣지·파이어폭스에서 시도해주세요.")}
                          </p>
                        )}
                      </>
                    )}
                    error={error}
                    doneMsg={doneMsg}
                    onCancel={() => handleRef.current?.cancel()}
                    onExport={() => { void exportAnimation(); }}
                  />
                ))}
            </div>

            {/* 애니메이션 해제 */}
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  if (
                    !(await confirmStudioDestructiveAction(
                      studioRemoveFrameAnimationRequest(element.frames?.length)
                    ))
                  ) return;
                  onRemoveAnimation();
                })();
              }}
              className={cn(buttonClass({ size: "sm", variant: "quiet", className: "gap-1.5 text-bad hover:text-bad" }), "w-full")}
            >
              <Trash2 size={13} />
              애니메이션 해제
            </button>
          </>
        )}
      </div>
    </section>
  );
}
