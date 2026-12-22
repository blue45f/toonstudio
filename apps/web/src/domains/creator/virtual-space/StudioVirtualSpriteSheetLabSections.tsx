import { AlignCenterHorizontal, Crosshair, Download, Eraser, Upload, UserRound, Wand2 } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_EMOTION_LABELS, type StudioEmotionKind } from "./studio-virtual-space-character-motion";
import {
  STUDIO_SPRITE_SHEET_PRESETS,
  type StudioSpriteSheetConfig,
  type StudioSpriteSheetGridGuess,
} from "./studio-virtual-space-sprite-sheet";
import {
  SPRITE_LAB_TREADMILL_SURFACES,
  spriteLabChipClass,
  type SpriteLabTreadmillSurface,
} from "./studio-virtual-sprite-sheet-lab-canvas";

export function StudioSpriteSheetUploadAndPresetsSection({
  draftImage,
  imageUrl,
  dragging,
  uploadError,
  gridInfo,
  stripCandidate,
  fileInputRef,
  onSetDragging,
  onFiles,
  onBakeAvatar,
  onAutoCalibrate,
  onRemoveBackground,
  onStabilizeFrames,
  onDownloadPng,
  onSynthesizeStrip,
  onApplyPreset,
}: {
  readonly draftImage: string;
  readonly imageUrl: string | null;
  readonly dragging: boolean;
  readonly uploadError: string | null;
  readonly gridInfo: string | null;
  readonly stripCandidate: { readonly dataUrl: string; readonly guess: StudioSpriteSheetGridGuess } | null;
  readonly fileInputRef: React.RefObject<HTMLInputElement | null>;
  readonly onSetDragging: (next: boolean) => void;
  readonly onFiles: (files: FileList | null) => void;
  readonly onBakeAvatar: () => void;
  readonly onAutoCalibrate: () => void;
  readonly onRemoveBackground: () => void;
  readonly onStabilizeFrames: () => void;
  readonly onDownloadPng: () => void;
  readonly onSynthesizeStrip: () => void;
  readonly onApplyPreset: (presetKey: string) => void;
}): React.ReactElement {
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");
  return (
    <>
      <div className="space-y-2">
        <span id="sprite-sheet-upload-label" className="block text-xs font-semibold text-fg">
          {bt("PNG · WebP 업로드", "Upload PNG or WebP")}
        </span>
        <div
          role="button"
          tabIndex={0}
          aria-labelledby="sprite-sheet-upload-label"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            onSetDragging(true);
          }}
          onDragLeave={() => onSetDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            onSetDragging(false);
            onFiles(event.dataTransfer.files);
          }}
          className={`flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-3 py-3.5 text-center text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            dragging
              ? "border-accent bg-accent-soft/40 text-accent"
              : "border-line-strong bg-panel text-fg-2 hover:border-accent hover:text-fg"
          }`}
        >
          <Upload size={16} aria-hidden />
          <span className="font-medium">
            {bt(
              "클릭하거나 PNG · WebP 시트를 끌어다 놓으세요 (768KB 이하 · 1행 스트립 자동 감지)",
              "Click or drag a PNG / WebP sheet here (under 768KB · auto-detects 1-row strips)",
            )}
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              onFiles(event.target.files);
              event.target.value = "";
            }}
            aria-label={bt("스프라이트 시트 PNG 선택", "Choose sprite sheet PNG")}
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="sprite-lab-bake-avatar-btn"
            onClick={onBakeAvatar}
            className={spriteLabChipClass(false)}
          >
            <UserRound size={14} aria-hidden />
            {bt("내 아바타 파츠로 시트 굽기", "Bake sheet from avatar parts")}
          </button>
          <button
            type="button"
            data-testid="sprite-lab-auto-calibrate-btn"
            onClick={onAutoCalibrate}
            className={spriteLabChipClass(false)}
          >
            <Crosshair size={14} aria-hidden />
            {bt("발끝 앵커 자동 보정", "Auto-calibrate foot pivot")}
          </button>
          <button
            type="button"
            data-testid="sprite-lab-remove-bg-btn"
            onClick={onRemoveBackground}
            className={spriteLabChipClass(false)}
          >
            <Eraser size={14} aria-hidden />
            {bt("배경색 자동 투명화", "Auto chroma-key background")}
          </button>
          <button
            type="button"
            data-testid="sprite-lab-stabilize-frames-btn"
            onClick={onStabilizeFrames}
            className={spriteLabChipClass(false)}
          >
            <AlignCenterHorizontal size={14} aria-hidden />
            {bt("프레임 떨림·접지 정렬", "Stabilize frame alignment")}
          </button>
          {imageUrl ? (
            <button
              type="button"
              data-testid="sprite-lab-download-png-btn"
              onClick={onDownloadPng}
              className={spriteLabChipClass(false)}
            >
              <Download size={14} aria-hidden />
              {bt("PNG 시트 내려받기", "Export PNG sheet")}
            </button>
          ) : null}
          {stripCandidate ? (
            <button
              type="button"
              data-testid="sprite-lab-synthesize-strip-btn"
              onClick={onSynthesizeStrip}
              className={spriteLabChipClass(true)}
            >
              <Wand2 size={14} aria-hidden />
              {bt("1행 스트립 → 4방향 시트 자동 합성", "Auto-expand 1-row strip to 4 directions")}
            </button>
          ) : null}
        </div>

        {uploadError ? (
          <p role="alert" className="text-xs font-semibold text-bad">
            {uploadError}
          </p>
        ) : null}
        {gridInfo ? <p className="text-xs font-medium text-accent">{gridInfo}</p> : null}
      </div>

      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-fg">{bt("내장 프리셋", "Built-in presets")}</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("프리셋", "Presets")}>
          {STUDIO_SPRITE_SHEET_PRESETS.map((preset) => {
            const selected = draftImage === `preset:${preset.key}`;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={selected}
                title={bt(preset.descriptionKo, preset.descriptionEn)}
                onClick={() => onApplyPreset(preset.key)}
                className={spriteLabChipClass(selected)}
              >
                {bt(preset.labelKo, preset.labelEn)}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

export function StudioSpriteSheetTreadmillControls({
  surface,
  onSelectSurface,
}: {
  readonly surface: SpriteLabTreadmillSurface;
  readonly onSelectSurface: (next: SpriteLabTreadmillSurface) => void;
}): React.ReactElement {
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");
  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-fg">
        {bt("바닥 주행 테스트 (발 미끄러짐 검수)", "Floor treadmill (foot-slide check)")}
      </span>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label={bt("바닥 주행 테스트", "Floor treadmill")}
        data-testid="sprite-lab-treadmill-group"
      >
        {SPRITE_LAB_TREADMILL_SURFACES.map((item) => (
          <button
            key={item.key}
            type="button"
            data-testid={`sprite-lab-treadmill-${item.key}`}
            aria-pressed={surface === item.key}
            onClick={() => onSelectSurface(item.key)}
            className={spriteLabChipClass(surface === item.key)}
          >
            {bt(item.ko, item.en)}
          </button>
        ))}
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly onChange: (value: number) => void;
}): React.ReactElement {
  return (
    <label className="inline-flex min-w-24 flex-col gap-1 text-xs text-fg-2 [word-break:keep-all]">
      <span className="font-medium">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        }}
        className="min-h-11 rounded-xl border border-line bg-card px-2.5 py-1.5 font-mono text-xs text-fg tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      />
    </label>
  );
}

export function StudioSpriteSheetGridDimensionsDetails({
  draft,
  onUpdateDraft,
}: {
  readonly draft: StudioSpriteSheetConfig;
  readonly onUpdateDraft: (patch: Partial<StudioSpriteSheetConfig>) => void;
}): React.ReactElement {
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");
  return (
    <details className="rounded-xl bg-panel p-3">
      <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between text-xs font-semibold text-fg">
        <span>
          {bt(
            `시트 격자 · 피벗 세부 수치 (${draft.directionCount}방향 × ${draft.framesPerDirection}열 · ${draft.frameWidth}×${draft.frameHeight}px)`,
            `Grid & pivot dimensions (${draft.directionCount} dirs × ${draft.framesPerDirection} cols · ${draft.frameWidth}×${draft.frameHeight}px)`,
          )}
        </span>
        <span className="font-mono text-fg-2 tabular-nums">
          ({draft.anchorX}, {draft.anchorY})
        </span>
      </summary>
      <div className="mt-3 flex flex-wrap items-end gap-2.5">
        <label className="inline-flex min-w-24 flex-col gap-1 text-xs text-fg-2">
          <span className="font-medium">{bt("방향 수", "Directions")}</span>
          <select
            value={draft.directionCount}
            onChange={(event) => onUpdateDraft({ directionCount: Number(event.target.value) === 8 ? 8 : 4 })}
            className="min-h-11 rounded-xl border border-line bg-card px-2.5 py-1.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <option value={4}>{bt("4방향", "4 directions")}</option>
            <option value={8}>{bt("8방향", "8 directions")}</option>
          </select>
        </label>
        <NumberField
          label={bt("방향당 프레임", "Frames / direction")}
          value={draft.framesPerDirection}
          min={1}
          max={16}
          step={1}
          onChange={(value) => onUpdateDraft({ framesPerDirection: Math.round(value) })}
        />
        <NumberField
          label={bt("셀 너비(px)", "Cell width (px)")}
          value={draft.frameWidth}
          min={8}
          max={1024}
          step={1}
          onChange={(value) => onUpdateDraft({ frameWidth: Math.round(value) })}
        />
        <NumberField
          label={bt("셀 높이(px)", "Cell height (px)")}
          value={draft.frameHeight}
          min={8}
          max={1024}
          step={1}
          onChange={(value) => onUpdateDraft({ frameHeight: Math.round(value) })}
        />
        <NumberField
          label={bt("걷기 프레임", "Walk frames")}
          value={draft.walkFrames ?? draft.framesPerDirection}
          min={1}
          max={draft.framesPerDirection}
          step={1}
          onChange={(value) => onUpdateDraft({ walkFrames: Math.round(value) })}
        />
        <NumberField
          label={bt("프레임레이트", "Frame rate")}
          value={draft.frameRate}
          min={1}
          max={30}
          step={1}
          onChange={(value) => onUpdateDraft({ frameRate: Math.round(value) })}
        />
        <NumberField
          label={bt("표시 높이(px)", "Display height (px)")}
          value={draft.displayHeight}
          min={48}
          max={256}
          step={1}
          onChange={(value) => onUpdateDraft({ displayHeight: Math.round(value) })}
        />
        <NumberField
          label={bt("앵커 X", "Anchor X")}
          value={draft.anchorX}
          min={0}
          max={1}
          step={0.05}
          onChange={(value) => onUpdateDraft({ anchorX: value })}
        />
        <NumberField
          label={bt("앵커 Y", "Anchor Y")}
          value={draft.anchorY}
          min={0}
          max={1}
          step={0.05}
          onChange={(value) => onUpdateDraft({ anchorY: value })}
        />
        <NumberField
          label={bt("오프셋 X", "Offset X")}
          value={draft.offsetX}
          min={-64}
          max={64}
          step={1}
          onChange={(value) => onUpdateDraft({ offsetX: Math.round(value) })}
        />
        <NumberField
          label={bt("오프셋 Y", "Offset Y")}
          value={draft.offsetY}
          min={-64}
          max={64}
          step={1}
          onChange={(value) => onUpdateDraft({ offsetY: Math.round(value) })}
        />
      </div>
    </details>
  );
}

export function StudioSpriteSheetEmotionPreviewStrip({
  previews,
}: {
  readonly previews: readonly { readonly emotion: StudioEmotionKind; readonly url: string }[];
}): React.ReactElement {
  const bt = useBilingual("StudioVirtualSpriteSheetCustomizer");
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-semibold text-fg">{bt("감정 표정 미리보기", "Emotion preview")}</span>
      <p className="text-xs text-fg-2">
        {bt(
          "이모트·작업 상태에 따라 전환되는 표정 세트예요 (프로시저럴 파츠 기준).",
          "Face expressions driven by emotes and work status (procedural character).",
        )}
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("감정", "Emotion")}>
        {previews.map((item) => (
          <figure
            key={item.emotion}
            className="m-0 inline-flex flex-col items-center gap-1 rounded-xl border border-line bg-card px-2.5 py-1.5 text-xs text-fg-2"
          >
            <img
              src={item.url}
              alt={bt(STUDIO_EMOTION_LABELS[item.emotion].ko, STUDIO_EMOTION_LABELS[item.emotion].en)}
              width={48}
              height={56}
              className="[image-rendering:pixelated]"
            />
            <figcaption className="font-medium">
              {bt(STUDIO_EMOTION_LABELS[item.emotion].ko, STUDIO_EMOTION_LABELS[item.emotion].en)}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
