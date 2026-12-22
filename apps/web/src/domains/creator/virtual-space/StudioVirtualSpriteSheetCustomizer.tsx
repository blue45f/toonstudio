import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioVirtualAvatarProfile } from "./studio-virtual-space-model";
import type { StudioSpriteDirection } from "./studio-virtual-space-sprite";
import {
  createMotionStateMachine,
  motionOneShotFinished,
  requestMotionState,
  sampleCustomSheetMotionCell,
  STUDIO_EMOTION_KINDS,
  type StudioMotionKind,
  type StudioMotionState,
} from "./studio-virtual-space-character-motion";
import {
  proceduralPaletteFromAvatarProfile,
  proceduralPartsFromAvatarProfile,
  renderProceduralCharacterPreview,
} from "./studio-virtual-space-character-procedural";
import {
  removeSpriteSheetSolidBackground,
  runSpriteSheetCanvasPixelTransform,
  stabilizeSpriteSheetCellAlignment,
} from "./studio-virtual-space-sprite-pixel-tools";
import {
  buildProceduralCharacterSheetConfig,
  calibrateSpriteSheetFootAnchor,
  detectHorizontalSpriteStrip,
  guessSpriteSheetGrid,
  readSpriteSheetDataUrl,
  readSpriteSheetDimensions,
  resolveCustomSpriteSheetImage,
  spriteSheetConfigSchema,
  STUDIO_SPRITE_SHEET_DIRECTIONS_4,
  STUDIO_SPRITE_SHEET_DIRECTIONS_8,
  STUDIO_SPRITE_SHEET_MAX_FILE_BYTES,
  STUDIO_SPRITE_SHEET_PRESETS,
  studioSpriteSheetPresetConfig,
  synthesizeFourDirectionSheetFromStrip,
  validateSpriteSheetFile,
  type StudioSpriteSheetConfig,
  type StudioSpriteSheetGridGuess,
} from "./studio-virtual-space-sprite-sheet";
import {
  drawSpriteLabFullSheetOverlay,
  drawSpriteLabPreviewFrame,
  SPRITE_LAB_DIRECTIONS,
  type SpriteLabPlaybackSpeed,
  type SpriteLabTreadmillSurface,
} from "./studio-virtual-sprite-sheet-lab-canvas";
import {
  StudioSpriteSheetEmotionPreviewStrip,
  StudioSpriteSheetGridDimensionsDetails,
  StudioSpriteSheetUploadAndPresetsSection,
} from "./StudioVirtualSpriteSheetLabSections";
import { StudioVirtualSpriteSheetPreviewCard } from "./StudioVirtualSpriteSheetPreviewCard";

/**
 * 프로 스프라이트 랩 (커스텀 스프라이트 시트 워크벤치)
 */
export function StudioVirtualSpriteSheetCustomizer(props: {
  readonly profile: StudioVirtualAvatarProfile;
  readonly onSave: (profile: StudioVirtualAvatarProfile) => boolean;
}): React.ReactElement {
  const { profile, onSave } = props;
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");

  const [draft, setDraft] = useState<StudioSpriteSheetConfig>(() =>
    profile.spriteSheet ?? studioSpriteSheetPresetConfig(STUDIO_SPRITE_SHEET_PRESETS[0]!),
  );
  const [motionKind, setMotionKind] = useState<StudioMotionKind>("idle");
  const [direction, setDirection] = useState<StudioSpriteDirection>("down");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [gridInfo, setGridInfo] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [stripCandidate, setStripCandidate] = useState<{
    readonly dataUrl: string;
    readonly guess: StudioSpriteSheetGridGuess;
  } | null>(null);

  const [paused, setPaused] = useState(false);
  const [lockedColumn, setLockedColumn] = useState<number | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<SpriteLabPlaybackSpeed>(1);
  const [onionSkin, setOnionSkin] = useState(false);
  const [showPivotGuide, setShowPivotGuide] = useState(true);
  const [treadmillSurface, setTreadmillSurface] = useState<SpriteLabTreadmillSurface>("atelier-wood");
  const [activeCell, setActiveCell] = useState<{ readonly row: number; readonly column: number }>({
    row: 0,
    column: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sheetCanvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const motionRef = useRef<StudioMotionState>(createMotionStateMachine("idle", 0));
  const motionKindRef = useRef<StudioMotionKind>(motionKind);
  motionKindRef.current = motionKind;
  const directionRef = useRef(direction);
  directionRef.current = direction;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const lockedColumnRef = useRef(lockedColumn);
  lockedColumnRef.current = lockedColumn;
  const playbackSpeedRef = useRef(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;
  const onionSkinRef = useRef(onionSkin);
  onionSkinRef.current = onionSkin;
  const showPivotGuideRef = useRef(showPivotGuide);
  showPivotGuideRef.current = showPivotGuide;
  const treadmillSurfaceRef = useRef<SpriteLabTreadmillSurface>(treadmillSurface);
  treadmillSurfaceRef.current = treadmillSurface;
  const activeCellRef = useRef(activeCell);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pivotDragRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly baseAnchorX: number;
    readonly baseAnchorY: number;
    readonly drawW: number;
    readonly drawH: number;
  } | null>(null);

  const applied = Boolean(profile.spriteSheet);

  useEffect(() => {
    try {
      setImageUrl(resolveCustomSpriteSheetImage({ image: draft.image }));
    } catch {
      setImageUrl(null);
    }
  }, [draft.image]);

  const redrawFullSheetOverlay = useCallback((highlightRow: number, highlightCol: number) => {
    const target = sheetCanvasRef.current;
    const img = imageRef.current;
    if (!target || !img) return;
    drawSpriteLabFullSheetOverlay(target, img, draftRef.current, highlightRow, highlightCol);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const render = (now: number) => {
      const config = draftRef.current;
      const scaledNow = now * playbackSpeedRef.current;
      const current = motionRef.current;
      if (!pausedRef.current && motionOneShotFinished(current, scaledNow)) {
        motionRef.current = requestMotionState(current, "idle", scaledNow);
      }
      const sample = sampleCustomSheetMotionCell(
        config,
        motionRef.current,
        directionRef.current,
        scaledNow,
        reduced || pausedRef.current,
      );
      const column =
        lockedColumnRef.current !== null
          ? Math.max(0, Math.min(config.framesPerDirection - 1, lockedColumnRef.current))
          : sample.column;
      const row = sample.row;
      if (activeCellRef.current.row !== row || activeCellRef.current.column !== column) {
        activeCellRef.current = { row, column };
        setActiveCell({ row, column });
      }
      drawSpriteLabPreviewFrame({
        ctx,
        canvas,
        img: imageRef.current,
        config,
        sample,
        row,
        column,
        paused: pausedRef.current,
        onionSkin: onionSkinRef.current,
        showPivotGuide: showPivotGuideRef.current,
        treadmillSurface: treadmillSurfaceRef.current,
        direction: directionRef.current,
        motionKind: motionKindRef.current,
        scaledNowMs: scaledNow,
      });
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const url = imageUrl;
    if (!url || typeof Image === "undefined") return undefined;
    const img = new Image();
    imageRef.current = img;
    img.onload = () => redrawFullSheetOverlay(activeCellRef.current.row, activeCellRef.current.column);
    img.onerror = () => {
      imageRef.current = null;
    };
    img.src = url;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [imageUrl, redrawFullSheetOverlay]);

  useEffect(() => {
    redrawFullSheetOverlay(activeCell.row, activeCell.column);
  }, [
    activeCell.column,
    activeCell.row,
    draft.directionCount,
    draft.frameHeight,
    draft.frameWidth,
    draft.framesPerDirection,
    redrawFullSheetOverlay,
  ]);

  const emotionPreviews = useMemo(() => {
    try {
      const palette = proceduralPaletteFromAvatarProfile(profile);
      const parts = proceduralPartsFromAvatarProfile(profile);
      return STUDIO_EMOTION_KINDS.map((emotion) => ({
        emotion,
        url: renderProceduralCharacterPreview(palette, parts, undefined, emotion).dataUrl,
      }));
    } catch {
      return [];
    }
  }, [profile]);

  const updateDraft = (patch: Partial<StudioSpriteSheetConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setStatus(null);
  };

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploadError(null);
    setStatus(null);
    setStripCandidate(null);
    const validation = validateSpriteSheetFile(file);
    if (!validation.ok) {
      setUploadError(
        validation.reason === "type"
          ? bt("PNG 또는 WebP 파일만 올릴 수 있어요.", "Only PNG or WebP files can be uploaded.")
          : bt(
              `파일이 너무 커요. ${(STUDIO_SPRITE_SHEET_MAX_FILE_BYTES / 1024).toFixed(0)}KB 이하의 PNG/WebP를 올려주세요.`,
              `The file is too large. Please upload a PNG or WebP under ${(STUDIO_SPRITE_SHEET_MAX_FILE_BYTES / 1024).toFixed(0)}KB.`,
            ),
      );
      return;
    }
    try {
      const dataUrl = await readSpriteSheetDataUrl(file);
      const { width, height } = await readSpriteSheetDimensions(dataUrl);
      const guess =
        guessSpriteSheetGrid(width, height, draft.directionCount) ??
        guessSpriteSheetGrid(width, height, draft.directionCount === 8 ? 4 : 8);
      const detectedDirections: 4 | 8 =
        guess && height === guess.frameHeight * 8
          ? 8
          : guess && height === guess.frameHeight * 4
            ? 4
            : draft.directionCount;

      if (guess) {
        setLockedColumn(null);
        updateDraft({
          image: dataUrl,
          directionCount: detectedDirections,
          frameWidth: guess.frameWidth,
          frameHeight: guess.frameHeight,
          framesPerDirection: guess.framesPerDirection,
          walkFrames: Math.min(guess.framesPerDirection, 6),
        });
        setGridInfo(
          bt(
            `격자 자동 감지: ${detectedDirections}방향 × ${guess.framesPerDirection}프레임 (${guess.frameWidth}×${guess.frameHeight}px)`,
            `Auto-detected grid: ${detectedDirections} directions × ${guess.framesPerDirection} frames (${guess.frameWidth}×${guess.frameHeight}px)`,
          ),
        );
      } else {
        const strip = detectHorizontalSpriteStrip(width, height);
        updateDraft({ image: dataUrl });
        if (strip) {
          setStripCandidate({ dataUrl, guess: strip });
          setGridInfo(
            bt(
              `1행 가로 스트립 감지 (${strip.framesPerDirection}프레임 · ${strip.frameWidth}×${strip.frameHeight}px). 아래 버튼으로 4방향 시트를 자동 합성할 수 있어요.`,
              `1-row horizontal strip detected (${strip.framesPerDirection} frames · ${strip.frameWidth}×${strip.frameHeight}px). Expand to a 4-direction sheet below.`,
            ),
          );
        } else {
          setGridInfo(
            bt(
              `이미지 크기는 ${width}×${height}px예요. 격자를 자동으로 찾지 못했어요. 아래에서 직접 맞춰 주세요.`,
              `Image is ${width}×${height}px — couldn't auto-detect the grid. Adjust it below.`,
            ),
          );
        }
      }
    } catch {
      setUploadError(
        bt("이미지를 읽지 못했어요. 다른 PNG/WebP로 다시 시도해주세요.", "Couldn't read the image. Please try another PNG or WebP."),
      );
    }
  };

  const handleSynthesizeStrip = () => {
    const img = imageRef.current;
    if (!stripCandidate || !img || !img.complete || img.naturalWidth <= 0) return;
    try {
      const { frameWidth, frameHeight, framesPerDirection } = stripCandidate.guess;
      const synthesizedUrl = synthesizeFourDirectionSheetFromStrip(img, frameWidth, frameHeight, framesPerDirection);
      setLockedColumn(null);
      updateDraft({
        image: synthesizedUrl,
        directionCount: 4,
        frameWidth,
        frameHeight,
        framesPerDirection,
        walkFrames: framesPerDirection,
      });
      setStripCandidate(null);
      setGridInfo(
        bt(
          `1행 스트립을 4방향 × ${framesPerDirection}프레임 표준 시트로 합성했어요.`,
          `Synthesized 4 directions × ${framesPerDirection} frames from the horizontal strip.`,
        ),
      );
    } catch {
      setUploadError(bt("4방향 시트 합성에 실패했어요.", "Could not synthesize a 4-direction sheet."));
    }
  };

  const handleAutoCalibrateFootPivot = () => {
    const img = imageRef.current;
    if (!img || !img.complete || img.naturalWidth <= 0) {
      setStatus(bt("시트 이미지를 먼저 불러와 주세요.", "Load a sprite sheet image first."));
      return;
    }
    const probe = document.createElement("canvas");
    probe.width = img.naturalWidth;
    probe.height = img.naturalHeight;
    const ctx = probe.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, probe.width, probe.height);
    const calibrated = calibrateSpriteSheetFootAnchor(
      pixels.data,
      probe.width,
      probe.height,
      draft.frameWidth,
      draft.frameHeight,
      draft.framesPerDirection,
    );
    updateDraft({ anchorX: calibrated.anchorX, anchorY: calibrated.anchorY, offsetX: 0, offsetY: 0 });
    setStatus(
      bt(
        `발끝 피벗 자동 보정 완료 (앵커 X ${calibrated.anchorX}, Y ${calibrated.anchorY})`,
        `Auto-calibrated foot pivot (Anchor X ${calibrated.anchorX}, Y ${calibrated.anchorY})`,
      ),
    );
  };

  const handleRemoveBackground = () => {
    const img = imageRef.current;
    const outcome = img
      ? runSpriteSheetCanvasPixelTransform(img, (rgba, width, height) =>
          removeSpriteSheetSolidBackground(rgba, width, height, draft.frameWidth, draft.frameHeight),
        )
      : null;
    if (!outcome) {
      setStatus(bt("시트 이미지를 먼저 불러와 주세요.", "Load a sprite sheet image first."));
      return;
    }
    if (outcome.removedPixels <= 0) {
      setStatus(
        bt(
          "이미 투명 배경이 적용되어 있어요. 내부 색상은 그대로 보존했어요.",
          "Background is already transparent. Interior highlights were preserved.",
        ),
      );
      return;
    }
    updateDraft({ image: outcome.dataUrl });
    setStatus(
      bt(
        `외곽 배경색(${outcome.detectedHex ?? "단색"}) ${outcome.removedPixels.toLocaleString()}px을 투명화했어요.`,
        `Removed ${outcome.removedPixels.toLocaleString()}px of ${outcome.detectedHex ?? "solid"} background.`,
      ),
    );
  };

  const handleStabilizeFrames = () => {
    const img = imageRef.current;
    const outcome = img
      ? runSpriteSheetCanvasPixelTransform(img, (rgba, width, height) =>
          stabilizeSpriteSheetCellAlignment(
            rgba,
            width,
            height,
            draft.frameWidth,
            draft.frameHeight,
            draft.directionCount,
            draft.framesPerDirection,
          ),
        )
      : null;
    if (!outcome) {
      setStatus(bt("시트 이미지를 먼저 불러와 주세요.", "Load a sprite sheet image first."));
      return;
    }
    if (outcome.adjustedCells <= 0) {
      setStatus(
        bt(
          "모든 프레임의 수평 중심과 발끝 접지선이 이미 균일하게 정렬되어 있어요.",
          "All frame centroids and foot baselines are already aligned.",
        ),
      );
      return;
    }
    updateDraft({ image: outcome.dataUrl });
    setStatus(
      bt(
        `${outcome.adjustedCells}개 프레임의 무게중심·접지선을 정렬했어요 (최대 보정 X ${outcome.maxShiftX}px · Y ${outcome.maxShiftY}px).`,
        `Stabilized ${outcome.adjustedCells} frames (max shift X ${outcome.maxShiftX}px · Y ${outcome.maxShiftY}px).`,
      ),
    );
  };

  const handleBakeCurrentAvatar = () => {
    try {
      const palette = proceduralPaletteFromAvatarProfile(profile);
      const parts = proceduralPartsFromAvatarProfile(profile);
      const baked = buildProceduralCharacterSheetConfig(palette, parts);
      setDraft(baked);
      setLockedColumn(null);
      setStripCandidate(null);
      setUploadError(null);
      setGridInfo(
        bt(
          `현재 아바타 파츠를 8방향 × ${baked.framesPerDirection}프레임 시트로 구웠어요.`,
          `Baked current avatar parts into an 8-direction × ${baked.framesPerDirection}-frame sheet.`,
        ),
      );
      setStatus(null);
    } catch {
      setStatus(bt("아바타 시트를 생성하지 못했어요.", "Could not bake avatar sprite sheet."));
    }
  };

  const handleDownloadSheetPng = () => {
    if (!imageUrl || typeof document === "undefined") return;
    const link = document.createElement("a");
    link.href = imageUrl;
    link.download = "toonstudio-sprite-sheet.png";
    link.click();
  };

  const applyPreset = (presetKey: string) => {
    const preset = STUDIO_SPRITE_SHEET_PRESETS.find((item) => item.key === presetKey);
    if (!preset) return;
    setDraft(studioSpriteSheetPresetConfig(preset));
    setLockedColumn(null);
    setStripCandidate(null);
    setGridInfo(null);
    setUploadError(null);
    setStatus(null);
  };

  const applySheet = () => {
    const parsed = spriteSheetConfigSchema.safeParse(draft);
    if (!parsed.success) {
      setStatus(bt("설정이 올바르지 않아요. 숫자 범위를 확인해주세요.", "The settings are invalid. Please check the numeric ranges."));
      return;
    }
    const ok = onSave({ ...profile, spriteSheet: parsed.data });
    setStatus(
      ok
        ? bt("스프라이트 시트를 적용했어요. 가상 오피스에서 바로 반영돼요.", "Sprite sheet applied. It takes effect in the virtual office right away.")
        : bt("저장에 실패했어요. 다시 시도해주세요.", "Save failed. Please try again."),
    );
  };

  const clearSheet = () => {
    const next = { ...profile };
    delete next.spriteSheet;
    const ok = onSave(next);
    setStatus(
      ok
        ? bt("커스텀 시트를 지우고 기본 캐릭터로 되돌렸어요.", "Custom sheet removed. Back to the default character.")
        : bt("저장에 실패했어요. 다시 시도해주세요.", "Save failed. Please try again."),
    );
  };

  const requestMotion = (kind: StudioMotionKind, now: number) => {
    setMotionKind(kind);
    setLockedColumn(null);
    setPaused(false);
    motionRef.current = requestMotionState(motionRef.current, kind, now * playbackSpeed);
  };

  const stepFrame = (delta: -1 | 1) => {
    const total = Math.max(1, draft.framesPerDirection);
    const currentCol = lockedColumn ?? activeCell.column;
    const nextCol = (currentCol + delta + total) % total;
    setPaused(true);
    setLockedColumn(nextCol);
  };

  const handleTransportKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      stepFrame(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      stepFrame(1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const idx = SPRITE_LAB_DIRECTIONS.findIndex((item) => item.key === direction);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = SPRITE_LAB_DIRECTIONS[(idx + step + SPRITE_LAB_DIRECTIONS.length) % SPRITE_LAB_DIRECTIONS.length];
      if (next) setDirection(next.key);
    }
  };

  const handleSheetCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = sheetCanvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ratioX = (event.clientX - rect.left) / rect.width;
    const ratioY = (event.clientY - rect.top) / rect.height;
    const col = Math.max(0, Math.min(draft.framesPerDirection - 1, Math.floor(ratioX * draft.framesPerDirection)));
    const row = Math.max(0, Math.min(draft.directionCount - 1, Math.floor(ratioY * draft.directionCount)));
    const nextDirection =
      draft.directionCount === 4
        ? (STUDIO_SPRITE_SHEET_DIRECTIONS_4[row] ?? "down")
        : (STUDIO_SPRITE_SHEET_DIRECTIONS_8[row] ?? "down");
    setDirection(nextDirection);
    setPaused(true);
    setLockedColumn(col);
  };

  const handlePreviewPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!showPivotGuide || event.button !== 0) return;
    const scale = Math.min(196 / draft.frameWidth, 196 / draft.frameHeight);
    pivotDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseAnchorX: draft.anchorX,
      baseAnchorY: draft.anchorY,
      drawW: Math.max(16, draft.frameWidth * scale),
      drawH: Math.max(16, draft.frameHeight * scale),
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePreviewPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = pivotDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const nextAnchorX = Number(Math.max(0, Math.min(1, drag.baseAnchorX - dx / drag.drawW)).toFixed(3));
    const nextAnchorY = Number(Math.max(0, Math.min(1, drag.baseAnchorY - dy / drag.drawH)).toFixed(3));
    updateDraft({ anchorX: nextAnchorX, anchorY: nextAnchorY });
  };

  const handlePreviewPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pivotDragRef.current?.pointerId === event.pointerId) {
      pivotDragRef.current = null;
      try {
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      } catch {
        // 포인터 캡처 해제 무시
      }
    }
  };

  return (
    <section
      aria-label={bt("스프라이트 시트", "Sprite sheet")}
      className="mt-5 space-y-4 border-t border-line/70 pt-4 text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-fg">
            {bt("프로 스프라이트 랩 · 커스텀 시트", "Pro Sprite Lab · Custom Sheet")}
          </h3>
          <p className="mt-0.5 text-xs text-fg-2">
            {bt(
              "PNG·WebP 시트나 1행 보행 스트립을 올리면 2D 가상 스튜디오 내 캐릭터에 실시간 반영돼요.",
              "Upload a PNG/WebP sheet or 1-row walk strip to render live in the 2D virtual studio.",
            )}
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${
            applied ? "border-good bg-raised text-good" : "border-line bg-panel text-fg-2"
          }`}
        >
          {applied
            ? bt("적용 중: 커스텀 스프라이트 시트", "Active: custom sprite sheet")
            : bt("현재는 기본 캐릭터를 사용 중이에요.", "Currently using the default character.")}
        </span>
      </div>

      <StudioSpriteSheetUploadAndPresetsSection
        draftImage={draft.image}
        imageUrl={imageUrl}
        dragging={dragging}
        uploadError={uploadError}
        gridInfo={gridInfo}
        stripCandidate={stripCandidate}
        fileInputRef={fileInputRef}
        onSetDragging={setDragging}
        onFiles={(files) => {
          void handleFiles(files);
        }}
        onBakeAvatar={handleBakeCurrentAvatar}
        onAutoCalibrate={handleAutoCalibrateFootPivot}
        onRemoveBackground={handleRemoveBackground}
        onStabilizeFrames={handleStabilizeFrames}
        onDownloadPng={handleDownloadSheetPng}
        onSynthesizeStrip={handleSynthesizeStrip}
        onApplyPreset={applyPreset}
      />

      <StudioVirtualSpriteSheetPreviewCard
        canvasRef={canvasRef}
        draft={draft}
        activeCell={activeCell}
        motionKind={motionKind}
        direction={direction}
        paused={paused}
        lockedColumn={lockedColumn}
        playbackSpeed={playbackSpeed}
        onionSkin={onionSkin}
        showPivotGuide={showPivotGuide}
        treadmillSurface={treadmillSurface}
        onPreviewPointerDown={handlePreviewPointerDown}
        onPreviewPointerMove={handlePreviewPointerMove}
        onPreviewPointerUp={handlePreviewPointerUp}
        onTransportKeyDown={handleTransportKeyDown}
        onStepFrame={stepFrame}
        onTogglePlay={() => {
          if (paused) {
            setPaused(false);
            setLockedColumn(null);
          } else {
            setPaused(true);
            setLockedColumn(activeCell.column);
          }
        }}
        onToggleOnionSkin={() => setOnionSkin((prev) => !prev)}
        onTogglePivotGuide={() => setShowPivotGuide((prev) => !prev)}
        onScrubFrame={(frameIndex) => {
          setPaused(true);
          setLockedColumn(frameIndex);
        }}
        onSelectPlaybackSpeed={setPlaybackSpeed}
        onSelectTreadmillSurface={setTreadmillSurface}
        onSelectDirection={setDirection}
        onRequestMotion={(kind) =>
          requestMotion(kind, typeof performance !== "undefined" ? performance.now() : Date.now())
        }
      />

      {imageUrl ? (
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-fg">
            {bt("시트 전체 · 셀 클릭 시 해당 방향·프레임으로 즉시 이동", "Full sheet · Click any cell to inspect that frame")}
          </span>
          <div className="overflow-x-auto rounded-xl bg-panel p-2">
            <canvas
              ref={sheetCanvasRef}
              role="img"
              aria-label={bt("스프라이트 시트 격자", "Sprite sheet grid")}
              onClick={handleSheetCanvasClick}
              className="max-w-full cursor-crosshair rounded-lg border border-line bg-card"
            />
          </div>
        </div>
      ) : null}

      <StudioSpriteSheetGridDimensionsDetails draft={draft} onUpdateDraft={updateDraft} />
      <StudioSpriteSheetEmotionPreviewStrip previews={emotionPreviews} />

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={applySheet}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-accent bg-accent px-4 py-2 text-sm font-bold text-on-accent shadow-xs transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {bt("시트 적용하기", "Apply sheet")}
        </button>
        {applied ? (
          <button
            type="button"
            onClick={clearSheet}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line-strong bg-card px-4 py-2 text-sm font-semibold text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {bt("되돌리기 (기본 캐릭터)", "Revert to default")}
          </button>
        ) : null}
      </div>

      {status ? (
        <p role="status" className="text-xs font-semibold text-accent">
          {status}
        </p>
      ) : null}
    </section>
  );
}
