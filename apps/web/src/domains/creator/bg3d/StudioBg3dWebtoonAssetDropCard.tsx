import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Layers,
  Upload,
} from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from "react";

import {
  WEBTOON_ASSET_SCALE_CATEGORIES,
  WEBTOON_NPR_QUICK_LOOK_PRESETS,
  computeWebtoonAssetNormalizationPlan,
  getWebtoonNprQuickLookPreset,
  parseGlbBinaryInspection,
  type GlbBinaryInspectionSuccess,
  type WebtoonAssetDeviceProfile,
  type WebtoonAssetScaleCategory,
  type WebtoonNprQuickLookId,
  type WebtoonNprQuickLookPreset,
} from "./studio-bg3d-webtoon-asset-normalizer";

export interface StudioBg3dWebtoonAssetDropCardProps {
  readonly disabled?: boolean;
  readonly deviceProfile?: WebtoonAssetDeviceProfile;
  readonly defaultExpanded?: boolean;
  readonly onImportPreparedFile: (
    file: File,
    lookPreset: WebtoonNprQuickLookPreset,
  ) => void | Promise<boolean | void>;
  readonly onApplyQuickLook?: (lookPreset: WebtoonNprQuickLookPreset) => void;
}

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PILL_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const PILL_IDLE = `${PILL_BASE} border-line bg-panel text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg`;
const PILL_ACTIVE = `${PILL_BASE} border-accent bg-accent-soft text-accent`;

function formatFileSizeKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/**
 * AI 3D 생성 모델 · Blender GLB를 드래그해 바닥(Y=0) 접지·웹툰 실측 크기·면 수 예산을 점검하고
 * 원클릭 웹툰 선화 스타일과 함께 바로 장면에 가져오는 카드.
 */
export function StudioBg3dWebtoonAssetDropCard({
  disabled = false,
  deviceProfile = "desktop",
  defaultExpanded = false,
  onImportPreparedFile,
  onApplyQuickLook,
}: StudioBg3dWebtoonAssetDropCardProps): ReactElement {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [dragActive, setDragActive] = useState(false);
  const [category, setCategory] = useState<WebtoonAssetScaleCategory>("prop");
  const [quickLookId, setQuickLookId] = useState<WebtoonNprQuickLookId>("crisp-ink");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<GlbBinaryInspectionSuccess | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeLook = useMemo(
    () => getWebtoonNprQuickLookPreset(quickLookId),
    [quickLookId],
  );

  const normalizationPlan = useMemo(
    () =>
      inspection
        ? computeWebtoonAssetNormalizationPlan(inspection, category, deviceProfile)
        : null,
    [inspection, category, deviceProfile],
  );

  const inspectFile = async (file: File | null | undefined): Promise<void> => {
    if (!file) return;
    setErrorMessage(null);
    setStatusMessage(null);
    if (!file.name.toLowerCase().endsWith(".glb")) {
      setSelectedFile(null);
      setInspection(null);
      setErrorMessage("먼저 .glb 확장자 3D 파일을 올려 주세요.");
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const result = parseGlbBinaryInspection(new Uint8Array(buffer));
      if (!result.ok) {
        setSelectedFile(null);
        setInspection(null);
        setErrorMessage(result.messageKo);
        return;
      }
      setSelectedFile(file);
      setInspection(result);
      setStatusMessage(`${file.name} 모델의 크기·바닥 높이·면 수를 점검했어요.`);
    } catch {
      setSelectedFile(null);
      setInspection(null);
      setErrorMessage("파일을 읽는 중 문제가 생겼어요. 다시 선택해 주세요.");
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const picked = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    void inspectFile(picked);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!disabled) setDragActive(true);
  };

  const handleDragLeave = (): void => {
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragActive(false);
    if (disabled) return;
    const dropped = event.dataTransfer?.files?.[0] ?? null;
    void inspectFile(dropped);
  };

  const handleImportClick = async (): Promise<void> => {
    if (!selectedFile || disabled || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const outcome = await onImportPreparedFile(selectedFile, activeLook);
      if (outcome === false) {
        setErrorMessage("모델을 장면에 불러오지 못했어요. 이용 권리 입력과 파일 상태를 확인해 주세요.");
        return;
      }
      onApplyQuickLook?.(activeLook);
      setStatusMessage(
        `${selectedFile.name} 모델을 '${activeLook.labelKo}' 스타일 준비 상태로 전달했어요.`,
      );
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error
          ? cause.message
          : "모델 가져오기를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const badgeTone =
    normalizationPlan?.budgetStatus === "over-budget"
      ? "border-bad/40 bg-bad-soft text-bad"
      : normalizationPlan?.budgetStatus === "caution"
        ? "border-warn/40 bg-warning-soft text-warn"
        : "border-good/40 bg-good-soft text-good";

  return (
    <details
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      data-testid="bg3d-webtoon-asset-drop-card"
      className="group mt-3 rounded-2xl border border-line bg-card/70 open:bg-card"
    >
      <summary
        data-testid="bg3d-webtoon-asset-drop-toggle"
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-bold text-fg marker:content-none [word-break:keep-all] ${FOCUS_RING}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers size={15} className="shrink-0 text-accent" aria-hidden />
          <span className="truncate">AI 3D · 외부 GLB 웹툰 자동 맞춤</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {selectedFile && normalizationPlan ? (
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeTone}`}>
              {normalizationPlan.budgetBadgeKo}
            </span>
          ) : (
            <span className="text-[11px] font-medium text-fg-3">바닥 맞춤 · 선화</span>
          )}
          <ChevronDown
            size={14}
            aria-hidden
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </summary>

      <div className="space-y-3 border-t border-line p-3 text-xs">
        <p className="leading-relaxed text-fg-2 [word-break:keep-all]">
          외부 AI 3D 생성기나 Blender에서 만든 GLB 파일을 끌어다 놓으면 바닥(Y=0) 접지, 웹툰 실측 크기, 면 수 예산을 먼저 점검하고 원클릭 웹툰 스타일로 가져와요.
        </p>

        <div
          data-testid="bg3d-webtoon-drop-zone"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-4 text-center transition-colors motion-reduce:transition-none ${
            dragActive
              ? "border-accent bg-accent-soft/60 text-fg"
              : "border-line-strong bg-panel/70 text-fg-2"
          }`}
        >
          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            accept=".glb,model/gltf-binary"
            disabled={disabled || submitting}
            aria-label="웹툰 자동 맞춤용 GLB 파일 선택"
            className="sr-only"
            onChange={handleFileChange}
          />
          <Upload size={18} className="text-accent" aria-hidden />
          <p className="font-semibold text-fg [word-break:keep-all]">
            {selectedFile
              ? `${selectedFile.name} (${formatFileSizeKb(selectedFile.size)})`
              : "여기에 GLB 파일을 끌어다 놓거나 직접 고르세요"}
          </p>
          <button
            type="button"
            disabled={disabled || submitting}
            onClick={() => fileInputRef.current?.click()}
            className={PILL_IDLE}
          >
            GLB 파일 고르기
          </button>
        </div>

        <div className="space-y-1.5">
          <span className="block font-semibold text-fg">실측 웹툰 크기 기준</span>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="웹툰 크기 기준 선택">
            {WEBTOON_ASSET_SCALE_CATEGORIES.map((item) => {
              const active = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  title={item.hintKo}
                  disabled={disabled || submitting}
                  onClick={() => setCategory(item.id)}
                  className={active ? PILL_ACTIVE : PILL_IDLE}
                >
                  {active ? <Check size={13} aria-hidden /> : null}
                  <span>{item.labelKo}</span>
                </button>
              );
            })}
          </div>
        </div>

        {inspection && normalizationPlan ? (
          <div
            data-testid="bg3d-webtoon-inspection-summary"
            className="space-y-2 rounded-xl border border-line bg-panel p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-fg [word-break:keep-all]">사전 점검 결과</span>
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badgeTone}`}>
                {normalizationPlan.budgetStatus === "ready" ? (
                  <CheckCircle2 size={12} aria-hidden />
                ) : (
                  <AlertTriangle size={12} aria-hidden />
                )}
                {normalizationPlan.budgetBadgeKo}
              </span>
            </div>

            <dl className="grid grid-cols-3 gap-2 tabular-nums">
              <div className="rounded-lg border border-line bg-card p-2">
                <dt className="text-[11px] text-fg-3">면 수</dt>
                <dd className="font-bold text-fg">{inspection.triangleCount.toLocaleString("ko-KR")}면</dd>
              </div>
              <div className="rounded-lg border border-line bg-card p-2">
                <dt className="text-[11px] text-fg-3">재질 수</dt>
                <dd className="font-bold text-fg">{inspection.materialCount}개</dd>
              </div>
              <div className="rounded-lg border border-line bg-card p-2">
                <dt className="text-[11px] text-fg-3">맞춤 높이</dt>
                <dd className="font-bold text-accent">{normalizationPlan.normalizedSizeMeters[1]}m</dd>
              </div>
            </dl>

            <p className="text-[11px] leading-relaxed text-fg-2 [word-break:keep-all]">
              {normalizationPlan.summaryKo}
            </p>

            {normalizationPlan.warningsKo.length > 0 ? (
              <ul className="space-y-1 rounded-lg border border-warn/40 bg-warning-soft p-2 text-[11px] text-fg">
                {normalizationPlan.warningsKo.map((warning) => (
                  <li key={warning} className="[word-break:keep-all]">
                    • {warning}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <span className="block font-semibold text-fg">원클릭 웹툰 선화·명암 스타일</span>
          <div className="grid gap-1.5" role="group" aria-label="웹툰 선화 스타일 선택">
            {WEBTOON_NPR_QUICK_LOOK_PRESETS.map((preset) => {
              const active = quickLookId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled || submitting}
                  onClick={() => {
                    setQuickLookId(preset.id);
                    onApplyQuickLook?.(preset);
                  }}
                  className={`${active ? PILL_ACTIVE : PILL_IDLE} flex-col items-start text-left`}
                >
                  <span className="flex w-full items-center justify-between gap-2 font-bold">
                    <span>{preset.labelKo}</span>
                    <span className="text-[11px] font-medium tabular-nums opacity-80">
                      {preset.inkLineWeightPx.toFixed(1)}px · {preset.toneBandCount}단 명암
                    </span>
                  </span>
                  <span className="text-[11px] font-normal text-fg-2 [word-break:keep-all]">
                    {preset.summaryKo}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          data-testid="bg3d-webtoon-import-prepared-btn"
          disabled={disabled || submitting || !selectedFile}
          onClick={() => void handleImportClick()}
          className={`inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent [word-break:keep-all] transition-[background-color,transform,opacity] duration-150 hover:bg-accent-2 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`}
        >
          <Upload size={14} aria-hidden />
          <span>{submitting ? "웹툰 스타일로 가져오는 중…" : "바닥 맞춤·웹툰 스타일로 가져오기"}</span>
        </button>

        {statusMessage ? (
          <p role="status" aria-live="polite" data-testid="bg3d-webtoon-drop-status" className="text-[11px] text-good [word-break:keep-all]">
            {statusMessage}
          </p>
        ) : null}
        {errorMessage ? (
          <p role="alert" data-testid="bg3d-webtoon-drop-error" className="text-[11px] text-bad [word-break:keep-all]">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </details>
  );
}
