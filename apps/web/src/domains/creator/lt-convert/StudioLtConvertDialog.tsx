/**
 * LT 변환 다이얼로그.
 *
 * 3D 뷰 렌더 캡처 또는 이미지 파일의 픽셀을 입력받아 선화 레이어와 톤 레이어
 * 미리보기를 보여주고, 슬라이더(톤 농도/선 굵기/선 임계값)로 조절한 뒤
 * 적용하면 두 레이어의 `ImageData`를 `onApply`로 전달한다.
 * 레이어 문서에 실제로 커밋하는 것은 호출 측(레이어 API 경계)의 몫이다.
 * (연동 페이로드 규격은 `studio-lt-convert-layer.ts` 참고)
 */
import { ImagePlus, X } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

import { LtThreeLayerStackGlyph } from "../components/StudioVisualControlGlyphs";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";

import {
  LT_DEPTH_PRESET_LIST,
  convertStudioLtImage,
  STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE,
  STUDIO_LT_CONVERT_DEFAULT_OPTIONS,
  STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE,
  STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE,
  STUDIO_LT_CONVERT_TONE_DENSITY_RANGE,
  type LtDepthAttenuationPresetId,
  type StudioLtConvertOptions,
  type StudioLtConvertResult,
} from "./studio-lt-convert";
import type { StudioLtVectorLineConversion } from "./studio-lt-convert-vector";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "./studio-lt-convert-i18n";

export type StudioLtConvertSourceStatus =
  | "idle"
  | "capturing"
  | "ready"
  | "error";

/** 다이얼로그에 전달되는 변환 소스. 캡처는 호출 측(HUD)이 수행한다. */
export interface StudioLtConvertDialogSource {
  readonly status: StudioLtConvertSourceStatus;
  readonly imageData: ImageData | null;
  readonly depthBuffer?: Float32Array | Uint8Array | null;
  readonly normalBuffer?: Uint8Array | Uint8ClampedArray | null;
  readonly alphaCutoutMaterialMask?: Uint8Array | null;
  readonly error: string | null;
  readonly label: string;
}

export interface StudioLtConvertDialogProps {
  readonly open: boolean;
  readonly source: StudioLtConvertDialogSource;
  /** 레이어 반영 실패 등 적용 단계의 오류 메시지. */
  readonly applyError: string | null;
  /** 이미지 파일로 소스를 교체한다. */
  readonly onImportImage: (file: File) => void;
  readonly onApply?: (result: StudioLtConvertResult) => void;
  readonly applying?: boolean;
  readonly onDownload?: (result: StudioLtConvertResult, kind: "line" | "tone") => void;
  /**
   * 벡터 출력 실험: 지정하면 "주선을 벡터로 적용" 동작이 나타난다.
   * LT 결과의 주선만 편집 가능한 벡터 패스(VectorLayer)로 변환해 전달한다.
   * 미지정 시 기존 래스터 적용 동선과 100% 동일하다.
   */
  readonly onApplyVectorLine?: (conversion: StudioLtVectorLineConversion) => void;
  readonly onCancel: () => void;
}

type PreviewTab = "original" | "line" | "tone";

const PREVIEW_TABS: readonly PreviewTab[] = ["original", "line", "tone"];

function SliderRow({
  id,
  label,
  display,
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly display: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}): ReactElement {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-fg-2">
          {label}
        </label>
        <output htmlFor={id} className="text-xs tabular-nums text-fg-3">
          {display}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className={cn("mt-1 w-full accent-accent", STUDIO_FOCUS_RING)}
      />
    </div>
  );
}

export function StudioLtConvertDialog({
  open,
  source,
  applyError,
  onImportImage,
  onApply,
  onDownload,
  applying = false,
  onApplyVectorLine,
  onCancel,
}: StudioLtConvertDialogProps): ReactElement | null {
  const t = useT();
  const id = useId().replace(/:/gu, "");
  const dialogRef = useRef<HTMLElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const portalRootRef = useRef<HTMLElement | null>(
    typeof document === "undefined" ? null : document.body,
  );

  const [toneDensity, setToneDensity] = useState<number>(
    STUDIO_LT_CONVERT_DEFAULT_OPTIONS.toneDensity,
  );
  const [lineThickness, setLineThickness] = useState<number>(
    STUDIO_LT_CONVERT_DEFAULT_OPTIONS.lineThickness,
  );
  const [lineThresholdPercent, setLineThresholdPercent] = useState<number>(
    Math.round(STUDIO_LT_CONVERT_DEFAULT_OPTIONS.lineThreshold * 100),
  );
  const [screentone, setScreentone] = useState<boolean>(
    STUDIO_LT_CONVERT_DEFAULT_OPTIONS.screentone,
  );
  const [edgeThinning, setEdgeThinning] = useState<boolean>(
    STUDIO_LT_CONVERT_DEFAULT_OPTIONS.edgeThinning,
  );
  const [extractBlackFill, setExtractBlackFill] = useState<boolean>(
    STUDIO_LT_CONVERT_DEFAULT_OPTIONS.extractBlackFill,
  );
  const [blackFillThresholdPercent, setBlackFillThresholdPercent] = useState<number>(
    Math.round(STUDIO_LT_CONVERT_DEFAULT_OPTIONS.blackFillThreshold * 100),
  );
  const [enableDepthAttenuation, setEnableDepthAttenuation] = useState<boolean>(false);
  const [depthPreset, setDepthPreset] = useState<LtDepthAttenuationPresetId>("character-focus");
  const [separateAlphaCutoutMask, setSeparateAlphaCutoutMask] = useState<boolean>(false);
  const [tab, setTab] = useState<PreviewTab>("line");
  const [vectorStatus, setVectorStatus] = useState<string | null>(null);

  const options: StudioLtConvertOptions = useMemo(
    () => ({
      toneDensity,
      lineThickness,
      lineThreshold: lineThresholdPercent / 100,
      screentone,
      edgeThinning,
      extractBlackFill,
      blackFillThreshold: blackFillThresholdPercent / 100,
      enableDepthAttenuation,
      depthPreset,
      ...(source.depthBuffer ? { depthBuffer: source.depthBuffer } : {}),
      ...(source.normalBuffer ? { normalBuffer: source.normalBuffer } : {}),
      separateAlphaCutoutMask,
      ...(source.alphaCutoutMaterialMask ? { alphaCutoutMaterialMask: source.alphaCutoutMaterialMask } : {}),
    }),
    [
      toneDensity,
      lineThickness,
      lineThresholdPercent,
      screentone,
      edgeThinning,
      extractBlackFill,
      blackFillThresholdPercent,
      enableDepthAttenuation,
      depthPreset,
      source.depthBuffer,
      source.normalBuffer,
      separateAlphaCutoutMask,
      source.alphaCutoutMaterialMask,
    ],
  );

  const outcome = useMemo(() => {
    if (!source.imageData) return { result: null, error: null as string | null };
    try {
      return {
        result: convertStudioLtImage(source.imageData, options),
        error: null as string | null,
      };
    } catch (error) {
      return {
        result: null,
        error:
          error instanceof Error
            ? error.message
            : t("studio.ltConvert.convertFailed", "변환에 실패했어요."),
      };
    }
  }, [source.imageData, options, t]);

  // 변환 조건이 바뀌면 이전 벡터 적용 안내는 낡은 정보라 지운다.
  useEffect(() => {
    setVectorStatus(null);
  }, [outcome.result]);

  const handleApplyVectorLine = async (): Promise<void> => {
    if (!outcome.result || !onApplyVectorLine) return;
    try {
      // 벡터 변환 모듈(트레이스 착지 파이프라인 포함)은 쓸 때만 lazy 로드한다.
      const { convertStudioLtResultToVectorLine } = await import(
        "./studio-lt-convert-vector"
      );
      const conversion = convertStudioLtResultToVectorLine(outcome.result, {
        id: "lt-vector-line",
      });
      if (conversion.pieceCount === 0) {
        setVectorStatus(
          t("studio.ltConvert.vectorLineEmpty", "벡터로 남길 주선을 찾지 못했어요."),
        );
        return;
      }
      onApplyVectorLine(conversion);
      setVectorStatus(
        t(
          "studio.ltConvert.vectorLineApplied",
          "주선 {v0}개를 편집 가능한 벡터 패스로 남겼어요.",
        ).replace("{v0}", String(conversion.pieceCount)),
      );
    } catch (error) {
      setVectorStatus(
        error instanceof Error
          ? error.message
          : t("studio.ltConvert.convertFailed", "변환에 실패했어요."),
      );
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const drawable =
      tab === "line"
        ? outcome.result?.lineLayer
        : tab === "tone"
          ? outcome.result?.toneLayer
          : source.imageData;
    if (!drawable) {
      const context = canvas.getContext("2d");
      context?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    canvas.width = drawable.width;
    canvas.height = drawable.height;
    canvas.getContext("2d")?.putImageData(drawable, 0, 0);
  }, [tab, outcome, source.imageData]);

  useStudioModalSheet({
    activeKey: open ? "studio-lt-convert" : null,
    dialogRef,
    onDismiss: onCancel,
    resolveInitialFocus: (dialog) =>
      dialog.querySelector<HTMLElement>("[data-autofocus='true']"),
    rootRef: portalRootRef,
  });

  if (!open || typeof document === "undefined") return null;

  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  const slidersDisabled = source.status !== "ready" || outcome.result === null;
  const tabLabel: Record<PreviewTab, string> = {
    original: t("studio.ltConvert.tabOriginal", "원본"),
    line: t("studio.ltConvert.tabLine", "선화"),
    tone: t("studio.ltConvert.tabTone", "톤"),
  };

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % PREVIEW_TABS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + PREVIEW_TABS.length) % PREVIEW_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = PREVIEW_TABS.length - 1;
    }
    if (nextIndex >= 0) {
      event.preventDefault();
      const targetTab = PREVIEW_TABS[nextIndex];
      if (targetTab) {
        setTab(targetTab);
        tabButtonRefs.current[nextIndex]?.focus();
      }
    }
  };

  const content = (
    <div className="fixed inset-0 z-[140] flex items-stretch justify-center pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] sm:items-center sm:p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-modal-backdrop="true"
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-panel/85"
      />
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-studio-lt-convert-dialog="true"
        data-studio-shortcut-boundary="true"
        tabIndex={-1}
        className="relative flex h-[100dvh] min-h-0 w-full min-w-0 flex-col overflow-hidden border-line-strong bg-panel pb-[env(safe-area-inset-bottom)] text-fg shadow-2xl [word-break:keep-all] sm:h-auto sm:max-h-[92dvh] sm:max-w-3xl sm:rounded-2xl sm:border sm:pb-0"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line/70 px-4 py-3">
          <div>
            <h2 id={titleId} className="text-sm font-bold">
              {t("studio.ltConvert.title", "LT 변환")}
            </h2>
            <p id={descriptionId} className="mt-0.5 text-xs text-fg-3">
              {t(
                "studio.ltConvert.description",
                "3D 뷰 또는 이미지를 선화 레이어와 톤 레이어로 분리해요.",
              )}
            </p>
          </div>
          <button
            type="button"
            aria-label={t("studio.ltConvert.close", "닫기")}
            onClick={onCancel}
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-xl border border-line/70 bg-panel text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent motion-reduce:transition-none",
              STUDIO_FOCUS_RING,
            )}
          >
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto overscroll-contain px-4 py-4 md:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="min-w-0">
            <div
              role="group"
              aria-label={t("studio.ltConvert.preview", "미리보기")}
              className="mb-2 flex flex-wrap items-center gap-1.5"
            >
              {PREVIEW_TABS.map((previewTab, index) => (
                <button
                  key={previewTab}
                  ref={(el) => {
                    tabButtonRefs.current[index] = el;
                  }}
                  type="button"
                  tabIndex={tab === previewTab ? 0 : -1}
                  aria-pressed={tab === previewTab}
                  onClick={() => setTab(previewTab)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={cn(
                    "min-h-11 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none",
                    STUDIO_FOCUS_RING,
                    tab === previewTab
                      ? "border-accent/60 bg-accent text-on-accent"
                      : "border-line/70 bg-panel text-fg-2 hover:bg-accent-soft hover:text-accent",
                  )}
                >
                  {tabLabel[previewTab]}
                </button>
              ))}
              <span className="ml-auto text-xs tabular-nums text-fg-3">
                {source.status === "ready" && source.imageData
                  ? `${source.label} · ${source.imageData.width}×${source.imageData.height}`
                  : source.label}
              </span>
            </div>

            <div className="grid min-h-48 place-items-center overflow-hidden rounded-xl border border-line/70 bg-card p-2">
              {source.status === "capturing" ? (
                <p className="text-xs text-fg-3">
                  {t("studio.ltConvert.capturing", "소스를 불러오는 중…")}
                </p>
              ) : source.status === "error" ? (
                <div className="px-2 py-6 text-center">
                  <p role="alert" className="text-xs text-fg-2">
                    {source.error ??
                      t("studio.ltConvert.sourceFailed", "소스를 불러오지 못했어요.")}
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={cn(
                      "mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line/70 bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent motion-reduce:transition-none",
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    <ImagePlus size={14} aria-hidden />
                    {t("studio.ltConvert.importImage", "이미지 파일 불러오기")}
                  </button>
                </div>
              ) : (
                <canvas
                  ref={previewCanvasRef}
                  className="max-h-[46dvh] max-w-full rounded-md object-contain [forced-color-adjust:none] [image-rendering:auto]"
                  aria-label={t("studio.ltConvert.previewCanvas", "LT 변환 미리보기")}
                  role="img"
                />
              )}
            </div>
            <div
              data-testid="lt-three-layer-stack-preview"
              className="mt-3 space-y-1.5 rounded-xl border border-line/70 bg-card/85 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-fg">실시간 3층 분리 예상도</span>
                <span className="font-mono text-xs text-fg-3 tabular-nums">
                  선 {lineThickness}px · 임계 {lineThresholdPercent}% · 먹베타 {extractBlackFill ? "ON" : "OFF"} · {screentone ? "도트" : "계조"} {toneDensity}단
                </span>
              </div>
              <LtThreeLayerStackGlyph
                lineThickness={lineThickness}
                lineThreshold={lineThresholdPercent / 100}
                extractBlackFill={extractBlackFill}
                blackFillThreshold={blackFillThresholdPercent / 100}
                toneDensity={toneDensity}
                screentone={screentone}
              />
              <div className="grid grid-cols-4 gap-1 text-center text-xs font-medium text-fg-3">
                <span>1. 외곽선</span>
                <span className={extractBlackFill ? "text-fg" : "opacity-60"}>2. 먹베타</span>
                <span className="text-cool">3. {screentone ? "스크린톤" : "계조 톤"}</span>
                <span className="font-semibold text-accent">합성 결과</span>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={t("studio.ltConvert.importImage", "이미지 파일 불러오기")}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) onImportImage(file);
              }}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <SliderRow
              id={`${id}-tone-density`}
              label={t("studio.ltConvert.toneDensity", "톤 농도")}
              display={t("studio.ltConvert.toneDensityValue", "{v0}단계").replace(
                "{v0}",
                String(toneDensity),
              )}
              min={STUDIO_LT_CONVERT_TONE_DENSITY_RANGE.min}
              max={STUDIO_LT_CONVERT_TONE_DENSITY_RANGE.max}
              step={1}
              value={toneDensity}
              disabled={slidersDisabled}
              onChange={setToneDensity}
            />
            <SliderRow
              id={`${id}-line-thickness`}
              label={t("studio.ltConvert.lineThickness", "선 굵기")}
              display={t("studio.ltConvert.lineThicknessValue", "{v0}px").replace(
                "{v0}",
                String(lineThickness),
              )}
              min={STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE.min}
              max={STUDIO_LT_CONVERT_LINE_THICKNESS_RANGE.max}
              step={1}
              value={lineThickness}
              disabled={slidersDisabled}
              onChange={setLineThickness}
            />
            <SliderRow
              id={`${id}-line-threshold`}
              label={t("studio.ltConvert.lineThreshold", "선 임계값")}
              display={`${lineThresholdPercent}%`}
              min={STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE.min * 100}
              max={STUDIO_LT_CONVERT_LINE_THRESHOLD_RANGE.max * 100}
              step={1}
              value={lineThresholdPercent}
              disabled={slidersDisabled}
              onChange={setLineThresholdPercent}
            />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={screentone}
                disabled={slidersDisabled}
                onChange={(event) => setScreentone(event.currentTarget.checked)}
                className={cn("size-4 shrink-0 accent-accent", STUDIO_FOCUS_RING)}
              />
              {t("studio.ltConvert.screentone", "도트 스크린톤")}
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={edgeThinning}
                disabled={slidersDisabled}
                onChange={(event) => setEdgeThinning(event.currentTarget.checked)}
                className={cn("size-4 shrink-0 accent-accent", STUDIO_FOCUS_RING)}
              />
              {t("studio.ltConvert.edgeThinning", "선 세선화 (NMS)")}
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={extractBlackFill}
                disabled={slidersDisabled}
                onChange={(event) => setExtractBlackFill(event.currentTarget.checked)}
                className={cn("size-4 shrink-0 accent-accent", STUDIO_FOCUS_RING)}
              />
              {t("studio.ltConvert.extractBlackFill", "먹베타 추출")}
            </label>
            {extractBlackFill ? (
              <SliderRow
                id={`${id}-black-fill-threshold`}
                label={t("studio.ltConvert.blackFillThreshold", "먹베타 임계값")}
                display={`${blackFillThresholdPercent}%`}
                min={STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE.min * 100}
                max={STUDIO_LT_CONVERT_BLACK_FILL_THRESHOLD_RANGE.max * 100}
                step={1}
                value={blackFillThresholdPercent}
                disabled={slidersDisabled}
                onChange={setBlackFillThresholdPercent}
              />
            ) : null}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={enableDepthAttenuation}
                disabled={slidersDisabled}
                onChange={(event) => setEnableDepthAttenuation(event.currentTarget.checked)}
                className={cn("size-4 shrink-0 accent-accent", STUDIO_FOCUS_RING)}
              />
              {t("studio.ltConvert.depthAttenuation", "Z-Depth 깊이 감쇠 (1.8 / 1.1 / 0.5px)")}
            </label>
            {enableDepthAttenuation ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor={`${id}-depth-preset`} className="font-semibold text-fg-2">
                  깊이 프리셋
                </label>
                <select
                  id={`${id}-depth-preset`}
                  aria-label="Z-Depth 프리셋"
                  value={depthPreset}
                  disabled={slidersDisabled}
                  onChange={(event) => setDepthPreset(event.currentTarget.value as LtDepthAttenuationPresetId)}
                  className={cn("min-h-11 rounded-lg border border-line bg-card px-2 py-1 text-xs text-fg", STUDIO_FOCUS_RING)}
                >
                  {LT_DEPTH_PRESET_LIST.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.labelKo}</option>
                  ))}
                </select>
              </div>
            ) : null}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">
              <input
                type="checkbox"
                checked={separateAlphaCutoutMask}
                disabled={slidersDisabled}
                onChange={(event) => setSeparateAlphaCutoutMask(event.currentTarget.checked)}
                className={cn("size-4 shrink-0 accent-accent", STUDIO_FOCUS_RING)}
              />
              {t("studio.ltConvert.alphaCutoutMask", "유리·철망 알파 컷아웃 마스크 패스 분리")}
            </label>
            {outcome.error ? (
              <p role="alert" className="text-xs text-fg-2">
                {outcome.error}
              </p>
            ) : null}
          </div>
        </div>

        <footer className="border-t border-line/70 px-4 py-3">
          {applyError ? (
            <p role="alert" className="mb-2 text-xs text-fg-2">
              {applyError}
            </p>
          ) : null}
          {vectorStatus ? (
            <p role="status" className="mb-2 text-xs text-fg-2">
              {vectorStatus}
            </p>
          ) : null}
          {onApply ? <p className="mb-3 text-xs leading-relaxed text-fg-3">
            {t(
              "studio.ltConvert.applyNote",
              "적용하면 선화와 톤, 2개의 레이어가 생성돼요.",
            )}
          </p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className={cn(
                "min-h-11 rounded-xl border border-line/70 bg-panel px-4 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent motion-reduce:transition-none",
                STUDIO_FOCUS_RING,
              )}
            >
              {t("studio.ltConvert.cancel", "취소")}
            </button>
            {onApplyVectorLine ? (
              <button
                type="button"
                disabled={outcome.result === null}
                onClick={() => {
                  void handleApplyVectorLine();
                }}
                className={cn(
                  "min-h-11 rounded-xl border border-line/70 bg-panel px-4 py-2 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:bg-accent-soft hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                  STUDIO_FOCUS_RING,
                )}
              >
                {t("studio.ltConvert.applyVectorLine", "주선을 벡터로 적용")}
              </button>
            ) : null}
            {onDownload ? (["line", "tone"] as const).map((kind) => <button key={kind} type="button"
              disabled={!outcome.result} className={cn("min-h-11 rounded-lg border border-line px-3 text-xs", STUDIO_FOCUS_RING)}
              onClick={() => { if (outcome.result) onDownload(outcome.result, kind); }}>
              {kind === "line" ? t("studio.ltConvert.downloadLine", "선화 PNG 저장") : t("studio.ltConvert.downloadTone", "톤 PNG 저장")}
            </button>) : null}
            {onApply ? <button
              type="button"
              data-autofocus="true"
              aria-busy={applying}
              disabled={applying || outcome.result === null}
              onClick={() => {
                if (outcome.result) onApply(outcome.result);
              }}
              className={cn(
                "min-h-11 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-on-accent transition-colors duration-150 hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                STUDIO_FOCUS_RING,
              )}
            >
              {applying ? t("studio.ltConvert.addingLayers", "레이어 추가 중…") : t("studio.ltConvert.applyLayers", "원고에 선화·톤 추가")}
            </button> : null}
          </div>
        </footer>
      </section>
    </div>
  );

  return createPortal(content, document.body);
}
