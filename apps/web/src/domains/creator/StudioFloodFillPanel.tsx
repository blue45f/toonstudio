import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  ChevronDown,
  CircleStop,
  Info,
  Layers3,
  Loader2,
  PaintBucket,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import { useId } from "react";
import { FillGapAndUnderpaintGlyph } from "./components/StudioVisualControlGlyphs";
import { StudioLassoActionControl } from "./fill/StudioLassoActionControl";

import { computeStudioFloodFillBleedPreview } from "./brush/studio-flood-fill-bleed-preview";
import type { StudioAdvancedFillSettings } from "./fill/advanced-fill-settings";
import { FILL_SCOPE_EN, FILL_SETTING_EN, FILL_STATUS_EN } from "./fill/advanced-fill-words";
import {
  STUDIO_ADVANCED_FILL_LIMITS,
  STUDIO_ADVANCED_FILL_REFERENCE_SCOPE_DESCRIPTIONS,
  STUDIO_ADVANCED_FILL_REFERENCE_SCOPE_LABELS,
  STUDIO_ADVANCED_FILL_REFERENCE_SCOPES,
  STUDIO_ADVANCED_FILL_SETTING_LABELS,
  type StudioAdvancedFillSettingKey,
} from "./fill/advanced-fill-setting-store";

import {
  toleranceToPercent,
  type ColorDropGestureView,
} from "./studio-colordrop-gesture";

import { imageToolReason } from "./inspector/image-tool-reasons";

import type { AdvancedFillDiagnostics } from "./fill/advanced-fill";

import { cx } from "@/shared/lib/cx";
import { useI18n } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioFloodFillPanelProps {
  active: boolean;
  busy: boolean;
  fillColor: string;
  settings: StudioAdvancedFillSettings;
  referenceLayerCount: number;
  visibleRasterCount: number;
  selectedIsReference: boolean;
  canToggleSelectedReference?: boolean;
  targetUnsupportedReason?: string | null;
  /** Live ColorDrop drag snapshot from the canvas host; null outside a press/drag gesture. */
  colorDropGesture?: ColorDropGestureView | null;
  statusMessage?: string | null;
  diagnostics?: AdvancedFillDiagnostics | null;
  onToggleActive: () => void;
  onFillColorChange: (color: string) => void;
  onSettingsChange: (settings: StudioAdvancedFillSettings) => void;
  onToggleSelectedReference: () => void;
  onResetSettings: () => void;
  canUndoFill?: boolean;
  onUndoFill?: () => void;
}

const DIAGNOSTIC_STATUS_LABELS: Readonly<Record<AdvancedFillDiagnostics["status"], string>> = {
  applied: "채우기 적용",
  noop: "변경 없음",
  empty: "채울 영역 없음",
  "leak-guarded": "누수 보호 작동",
  aborted: "채우기 취소",
};

const controlFocusClass =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function safeCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  const normalized = Math.min(1, Math.max(0, value));
  return `${Math.round(normalized * 1_000) / 10}%`;
}

function formatPixelCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  return Math.floor(value).toLocaleString("ko-KR");
}

function formatSignedPixels(value: number): string {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value}px`;
}

function ToggleSetting({
  checked,
  disabled,
  label,
  description,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  description?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={cx(
        "grid min-h-11 min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-left",
        "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
        disabled && "cursor-not-allowed opacity-50"
      )}
    >
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-fg-2">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
            {description}
          </span>
        ) : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.checked)}
        className={cx(
          "size-5 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed",
          controlFocusClass
        )}
      />
    </label>
  );
}

/**
 * 메인 캔버스용 고급 채우기 설정 패널.
 *
 * 실제 픽셀 계산과 히스토리 커밋은 StudioPage가 담당하고, 이 컴포넌트는 도구 상태·설정·진단을
 * 접근 가능한 제어로만 표현한다. 따라서 별도 미리보기 캔버스나 독립 이미지 상태를 만들지 않는다.
 */
export function StudioFloodFillPanel({
  active,
  busy,
  fillColor,
  settings,
  referenceLayerCount,
  visibleRasterCount,
  selectedIsReference,
  canToggleSelectedReference = true,
  targetUnsupportedReason = null,
  colorDropGesture = null,
  statusMessage = null,
  diagnostics = null,
  onToggleActive,
  onFillColorChange,
  onSettingsChange,
  onToggleSelectedReference,
  onResetSettings,
  canUndoFill = false,
  onUndoFill,
}: StudioFloodFillPanelProps) {
  const bt = useBilingual("studio.fillPanel");
  const korean = useI18n((state) => state.lang).startsWith("ko");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const settingName = (key: StudioAdvancedFillSettingKey) => bt(STUDIO_ADVANCED_FILL_SETTING_LABELS[key], FILL_SETTING_EN[key]);
  const titleId = useId();
  const toolHelpId = useId();
  const unsupportedId = useId();
  const scopeId = useId();
  const scopeHelpId = useId();
  const toleranceId = useId();
  const toleranceHelpId = useId();
  const expansionId = useId();
  const closeGapId = useId();
  const closeGapHelpId = useId();
  const leakRatioId = useId();

  const safeReferenceLayerCount = safeCount(referenceLayerCount);
  const safeVisibleRasterCount = safeCount(visibleRasterCount);
  const selectedScopeUnavailable =
    (settings.referenceScope === "reference" && safeReferenceLayerCount === 0) ||
    (settings.referenceScope === "all-visible" && safeVisibleRasterCount === 0);
  const hasAccumulatedPreview = /^(?:누적 미리보기|Combined preview)/u.test(statusMessage ?? "");
  const erasing = typeof settings.lassoFill === "string";
  const cannotArm = Boolean(targetUnsupportedReason);
  // A missing reference is precisely when the artist needs this control. Keep designation available
  // even when the fill tool itself cannot arm; the panel is rendered only for an image selection.
  const referenceToggleDisabled = busy;

  function updateSetting<Key extends StudioAdvancedFillSettingKey>(
    key: Key,
    value: StudioAdvancedFillSettings[Key]
  ) {
    onSettingsChange({ ...settings, [key]: value });
  }

  const primaryDescriptionIds = [toolHelpId];
  if (targetUnsupportedReason) primaryDescriptionIds.push(unsupportedId);
  const bleedPreview = computeStudioFloodFillBleedPreview(settings, say);

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={busy}
      className="w-full min-w-0 overflow-hidden rounded-xl border border-line bg-panel/60"
    >
      <header className="border-b border-line px-3 py-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
              <PaintBucket size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 id={titleId} className="text-sm font-bold text-fg">
                {bt("고급 채우기", "Advanced fill")}
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {bt("메인 캔버스에서 선화 안쪽을 바로 채워요.", "Fill inside line art right on the canvas.")}
              </p>
            </div>
          </div>
          <span
            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-full border border-good/30 bg-good/10 px-2 text-xs font-semibold text-good"
            title={bt("이미지와 설정은 서버로 보내지 않아요.", "Your image and settings stay on this device.")}
          >
            <ShieldCheck size={12} aria-hidden="true" />
            {bt("브라우저 로컬", "On this device")}
          </span>
        </div>
      </header>

      <div className="space-y-3 p-3">
        <StudioLassoActionControl settings={settings} disabled={busy} onChange={onSettingsChange} />
        <div>
          <button
            type="button"
            aria-pressed={active}
            aria-describedby={primaryDescriptionIds.join(" ")}
            onClick={onToggleActive}
            disabled={!active && (busy || cannotArm)}
            className={cx(
              "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold transition-colors",
              controlFocusClass,
              active
                ? "border border-accent/45 bg-accent-soft text-accent hover:bg-accent-soft/70"
                : "border border-accent bg-accent text-on-accent hover:bg-accent-2",
              "disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-3 disabled:opacity-60"
            )}
          >
            {busy ? (
              <Loader2
                size={16}
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : active ? (
              <CircleStop size={16} aria-hidden="true" />
            ) : (
              <PaintBucket size={16} aria-hidden="true" />
            )}
            {busy
              ? active
                ? bt("계산 취소", "Cancel")
                : bt("계산 중…", "Working…")
              : erasing ? (active ? r3c07StatusText("studio.lassoEraser.stop", "올가미 지우개 종료") : r3c07StatusText("studio.lassoEraser.arm", "올가미 지우개 켜기"))
              : active
                ? bt("채우기 도구 종료", "Turn off fill")
                : bt("캔버스에서 채우기", "Fill on the canvas")}
          </button>
          <p id={toolHelpId} className="mt-1.5 text-center text-xs leading-relaxed text-fg-3">
            {busy
              ? active
                ? bt("진행 중에도 이 버튼으로 계산과 채우기 도구를 끝낼 수 있어요.", "Press this at any time to stop the fill and turn the tool off.")
                : bt("이전 계산이 끝나면 채우기 도구를 다시 켤 수 있어요.", "You can turn the fill tool on again when this one finishes.")
              : erasing ? r3c07StatusText("studio.lassoEraser.guide", "지울 영역을 둘러싸세요. 손을 떼면 적용되며 한 번에 되돌릴 수 있어요.")
              : settings.lassoFill ? r3c07StatusText("studio.lassoEraser.fillGuide", "도구를 켜고 채울 영역을 둘러싸세요.")
              : active
                ? bt("캔버스를 탭하면 지금 설정으로 채워요.", "Tap the canvas to fill with these settings.")
                : bt("도구를 켠 다음 채울 영역을 캔버스에서 탭하세요.", "Turn on the tool, then tap the area to fill.")}
          </p>
        </div>

        {targetUnsupportedReason ? (
          <p
            id={unsupportedId}
            role="alert"
            className="flex min-h-11 min-w-0 items-start gap-2 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{imageToolReason(targetUnsupportedReason, korean)}</span>
          </p>
        ) : null}

        {!erasing && <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_4rem] items-end gap-2">
          <div className="min-w-0 pb-1">
            <label htmlFor={`${scopeId}-color`} className="block text-xs font-semibold text-fg-2">
              {bt("채우기 색상", "Fill color")}
            </label>
            <span className="mt-1 block truncate font-mono text-xs tabular-nums text-fg-3">
              {fillColor.toUpperCase()}
            </span>
          </div>
          <input
            id={`${scopeId}-color`}
            type="color"
            aria-label={bt("채우기 색상 선택", "Choose the fill color")}
            value={fillColor}
            disabled={busy}
            onChange={(event) => onFillColorChange(event.currentTarget.value)}
            className={cx(
              "h-11 w-16 cursor-pointer rounded-lg border border-line bg-card p-1 transition-colors hover:border-line-strong",
              "disabled:cursor-not-allowed disabled:opacity-50",
              controlFocusClass
            )}
          />
        </div>

        <div className="min-w-0">
          <label htmlFor={scopeId} className="mb-1.5 block text-xs font-semibold text-fg-2">
            {settingName("referenceScope")}
          </label>
          <div className="relative min-w-0">
            <Layers3
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
              aria-hidden="true"
            />
            <select
              id={scopeId}
              aria-describedby={scopeHelpId}
              aria-invalid={selectedScopeUnavailable || undefined}
              value={settings.referenceScope}
              disabled={busy}
              onChange={(event) =>
                updateSetting(
                  "referenceScope",
                  event.currentTarget.value as StudioAdvancedFillSettings["referenceScope"]
                )
              }
              className={cx(
                "min-h-11 w-full min-w-0 truncate rounded-lg border border-line bg-card py-2 pl-9 pr-8 text-xs font-semibold text-fg outline-none transition-colors",
                "hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50",
                selectedScopeUnavailable && "border-warn/50",
                controlFocusClass
              )}
            >
              {STUDIO_ADVANCED_FILL_REFERENCE_SCOPES.map((scope) => {
                const layerCount =
                  scope === "reference"
                    ? safeReferenceLayerCount
                    : scope === "all-visible"
                      ? safeVisibleRasterCount
                      : null;
                const unavailable = layerCount === 0;
                return (
                  <option key={scope} value={scope} disabled={unavailable}>
                    {bt(STUDIO_ADVANCED_FILL_REFERENCE_SCOPE_LABELS[scope], FILL_SCOPE_EN[scope][0])}
                    {layerCount === null ? "" : ` · ${layerCount}`}
                  </option>
                );
              })}
            </select>
          </div>
          <p
            id={scopeHelpId}
            className={cx(
              "mt-1.5 text-xs leading-relaxed",
              selectedScopeUnavailable ? "text-warn" : "text-fg-3"
            )}
          >
            {selectedScopeUnavailable
              ? r3c07StatusText("studio.panelStatus.r3c07.floodFill.scopeUnavailable", "선택한 참조 범위에 사용할 수 있는 레이어가 없어요.")
              : bt(STUDIO_ADVANCED_FILL_REFERENCE_SCOPE_DESCRIPTIONS[settings.referenceScope], FILL_SCOPE_EN[settings.referenceScope][1])}
          </p>
        </div>

        <fieldset disabled={busy} className="min-w-0 border-y border-line/70 py-3">
          <legend className="sr-only">{bt("기본 채우기 설정", "Basic fill settings")}</legend>
          <div className="space-y-1">
            <div className="block min-w-0">
              <span className="flex min-w-0 items-center justify-between gap-3 text-xs">
                <span
                  id={`${toleranceId}-label`}
                  className="truncate font-semibold text-fg-2"
                >
                  {settingName("tolerance")}
                </span>
                <output
                  htmlFor={toleranceId}
                  className="shrink-0 font-mono font-semibold tabular-nums text-fg"
                >
                  {settings.tolerance} · {toleranceToPercent(settings.tolerance)}%
                </output>
              </span>
              <input
                id={toleranceId}
                type="range"
                aria-labelledby={`${toleranceId}-label`}
                aria-describedby={toleranceHelpId}
                min={STUDIO_ADVANCED_FILL_LIMITS.tolerance.min}
                max={STUDIO_ADVANCED_FILL_LIMITS.tolerance.max}
                step={STUDIO_ADVANCED_FILL_LIMITS.tolerance.step}
                value={settings.tolerance}
                onChange={(event) => updateSetting("tolerance", Number(event.currentTarget.value))}
                className={cx(
                  "h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50",
                  controlFocusClass
                )}
              />
              <p id={toleranceHelpId} className="mt-1.5 text-xs leading-relaxed text-fg-3">
                {bt("캔버스에서 채울 지점을 누른 채 옆으로 드래그하면 허용 오차를 %로 조절하며 미리볼 수 있어요. 손을 떼면 그 값으로 채우고, 취소하면 원래 값으로 돌아가요.", "Press a spot on the canvas and drag sideways to preview other tolerance values. Let go to fill with that value, or cancel to go back.")}
              </p>
              {colorDropGesture ? (
                <p
                  role="status"
                  className="mt-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2.5 py-1.5 text-xs font-semibold leading-relaxed text-accent"
                >
                  {say("임계값 드래그 중 {percent}% · 손을 떼면 이 값으로 채우고, 취소하면 {start}%로 돌아가요.", "Dragging: {percent}% · Let go to fill with this value, or cancel to go back to {start}%.", { percent: Math.round(colorDropGesture.percent), start: Math.round(colorDropGesture.startPercent) })}
                </p>
              ) : null}
            </div>

            <div className="block min-w-0">
              <span className="flex min-w-0 items-center justify-between gap-3 text-xs">
                <span
                  id={`${expansionId}-label`}
                  className="truncate font-semibold text-fg-2"
                >
                  {settingName("expansionPx")}
                </span>
                <output
                  htmlFor={expansionId}
                  className="shrink-0 font-mono font-semibold tabular-nums text-fg"
                >
                  {formatSignedPixels(settings.expansionPx)}
                </output>
              </span>
              <input
                id={expansionId}
                type="range"
                aria-labelledby={`${expansionId}-label`}
                min={STUDIO_ADVANCED_FILL_LIMITS.expansionPx.min}
                max={STUDIO_ADVANCED_FILL_LIMITS.expansionPx.max}
                step={STUDIO_ADVANCED_FILL_LIMITS.expansionPx.step}
                value={settings.expansionPx}
                onChange={(event) =>
                  updateSetting("expansionPx", Number(event.currentTarget.value))
                }
                className={cx(
                  "h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50",
                  controlFocusClass
                )}
              />
            </div>

            <div className="block min-w-0">
              <span className="flex min-w-0 items-center justify-between gap-3 text-xs">
                <span
                  id={`${closeGapId}-label`}
                  className="truncate font-semibold text-fg-2"
                >
                  {settingName("closeGapPx")}
                </span>
                <output
                  htmlFor={closeGapId}
                  className="shrink-0 font-mono font-semibold tabular-nums text-fg"
                >
                  {settings.closeGapPx}px
                </output>
              </span>
              <input
                id={closeGapId}
                type="range"
                aria-labelledby={`${closeGapId}-label`}
                aria-describedby={closeGapHelpId}
                min={STUDIO_ADVANCED_FILL_LIMITS.closeGapPx.min}
                max={STUDIO_ADVANCED_FILL_LIMITS.closeGapPx.max}
                step={STUDIO_ADVANCED_FILL_LIMITS.closeGapPx.step}
                value={settings.closeGapPx}
                onChange={(event) => updateSetting("closeGapPx", Number(event.currentTarget.value))}
                className={cx(
                  "h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50",
                  controlFocusClass
                )}
              />
              <p id={closeGapHelpId} className="mt-1.5 text-xs leading-relaxed text-fg-3">
                {bt("펜 선이 조금 끊겨 있어도 색이 밖으로 새지 않게 틈을 메워 채워요. 0으로 두면 틈을 메우지 않아요.", "Bridges small breaks in the lines so color doesn't leak out. 0 leaves gaps open.")}
              </p>
            </div>
          </div>
        </fieldset>

        <div
          data-studio-fill-bleed-preview="true"
          className="space-y-2 rounded-lg border border-line/75 bg-card/85 p-2.5 [word-break:keep-all]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-fg">{bt("번짐 범위 미리보기", "Spread preview")}</span>
            <span
              className={cx(
                "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold",
                bleedPreview.riskLevel === "wide"
                  ? "bg-warn/15 text-warn"
                  : bleedPreview.riskLevel === "moderate"
                    ? "bg-accent-soft text-accent"
                    : "bg-good/15 text-good",
              )}
            >
              {bleedPreview.riskLevel === "wide"
                ? bt("넓은 번짐 주의", "May spread wide")
                : bleedPreview.riskLevel === "moderate"
                  ? bt("중간 번짐", "Some spread")
                  : bt("안정 범위", "Safe")}
            </span>
          </div>
          <FillGapAndUnderpaintGlyph
            gapCloseRadiusPx={settings.closeGapPx}
            expansionPx={settings.expansionPx}
            fillColor={fillColor}
            protectMicroHighlights={settings.antiAlias}
          />
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-fg-3 tabular-nums">
            <span className="rounded border border-line/60 bg-panel px-2 py-1">
              {say("틈새 브리지 {gap}px · 선 굵기 보존", "Gap bridge {gap}px · Keeps line width", { gap: settings.closeGapPx })}
            </span>
            <span className="rounded border border-line/60 bg-panel px-2 py-1">
              {say("선 아래 확장 {amount} · <24px² 보호", "Under lines {amount} · Protects under 24px²", { amount: formatSignedPixels(settings.expansionPx) })}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-fg-3">{bleedPreview.summaryText}</p>
        </div>

        {onUndoFill ? (
          <button
            type="button"
            data-studio-fill-undo="true"
            onClick={onUndoFill}
            disabled={busy || !canUndoFill}
            className={cx(
              "inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors",
              "hover:border-line-strong hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50",
              controlFocusClass,
            )}
          >
            <Undo2 size={14} aria-hidden="true" />
            <span>{bt("마지막 작업 실행 취소", "Undo the last step")}</span>
          </button>
        ) : null}

        <details className="group/fill-advanced min-w-0 border-b border-line/70">
          <summary
            className={cx(
              "flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-semibold text-fg-2 marker:content-none",
              "hover:text-fg",
              controlFocusClass
            )}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{bt("고급 설정", "More settings")}</span>
            <ChevronDown
              size={15}
              className="shrink-0 transition-transform duration-200 group-open/fill-advanced:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <fieldset disabled={busy} className="min-w-0 pb-3">
            <legend className="sr-only">{bt("고급 채우기 설정", "Advanced fill settings")}</legend>
            <div className="divide-y divide-line/50">
              <ToggleSetting
                checked={settings.contiguous}
                disabled={busy}
                label={settingName("contiguous")}
                description={bt("시드와 이어진 영역만 채워요.", "Fills only the area connected to the spot you tap.")}
                onChange={(checked) => updateSetting("contiguous", checked)}
              />
              <ToggleSetting
                checked={settings.antiAlias}
                disabled={busy}
                label={settingName("antiAlias")}
                description={bt("채운 영역의 가장자리 픽셀을 부드럽게 다듬어요.", "Smooths the edge pixels of the filled area.")}
                onChange={(checked) => updateSetting("antiAlias", checked)}
              />
              <ToggleSetting
                checked={settings.continuousFill}
                disabled={busy}
                label={settingName("continuousFill")}
                description={bt("한 번 채운 뒤에도 도구를 켜 둬요.", "Keeps the tool on after each fill.")}
                onChange={(checked) => updateSetting("continuousFill", checked)}
              />
              <ToggleSetting
                checked={settings.leakGuard}
                disabled={busy}
                label={settingName("leakGuard")}
                description={bt("예상보다 넓게 번진 결과는 적용하기 전에 막아요.", "Stops a fill that spreads further than expected before it's applied.")}
                onChange={(checked) => updateSetting("leakGuard", checked)}
              />
              <div
                className={cx("block min-w-0 py-2", !settings.leakGuard && "opacity-50")}
              >
                <span className="flex min-w-0 items-center justify-between gap-3 text-xs">
                  <span
                    id={`${leakRatioId}-label`}
                    className="truncate font-semibold text-fg-2"
                  >
                    {settingName("leakGuardMaxFillRatio")}
                  </span>
                  <output
                    htmlFor={leakRatioId}
                    className="shrink-0 font-mono font-semibold tabular-nums text-fg"
                  >
                    {formatPercent(settings.leakGuardMaxFillRatio)}
                  </output>
                </span>
                <input
                  id={leakRatioId}
                  type="range"
                  aria-labelledby={`${leakRatioId}-label`}
                  min={STUDIO_ADVANCED_FILL_LIMITS.leakGuardMaxFillRatio.min}
                  max={STUDIO_ADVANCED_FILL_LIMITS.leakGuardMaxFillRatio.max}
                  step={STUDIO_ADVANCED_FILL_LIMITS.leakGuardMaxFillRatio.step}
                  value={settings.leakGuardMaxFillRatio}
                  disabled={busy || !settings.leakGuard}
                  onChange={(event) =>
                    updateSetting("leakGuardMaxFillRatio", Number(event.currentTarget.value))
                  }
                  className={cx(
                    "h-11 w-full cursor-pointer accent-accent disabled:cursor-not-allowed",
                    controlFocusClass
                  )}
                />
              </div>
              <ToggleSetting
                checked={settings.treatCanvasEdgeAsBoundary}
                disabled={busy}
                label={settingName("treatCanvasEdgeAsBoundary")}
                description={bt("열린 선 때문에 색이 캔버스 밖으로 새는 것을 줄여요.", "Keeps color from running off the canvas through open lines.")}
                onChange={(checked) => updateSetting("treatCanvasEdgeAsBoundary", checked)}
              />
            </div>
            <button
              type="button"
              onClick={onResetSettings}
              disabled={busy}
              className={cx(
                "mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors",
                "hover:border-line-strong hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50",
                controlFocusClass
              )}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {bt("고급 채우기 설정 초기화", "Reset fill settings")}
            </button>
          </fieldset>
        </details>

        {canToggleSelectedReference ? (
          <button
            type="button"
            aria-pressed={selectedIsReference}
            aria-describedby={targetUnsupportedReason ? unsupportedId : undefined}
            onClick={onToggleSelectedReference}
            disabled={referenceToggleDisabled}
            className={cx(
              "inline-flex min-h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors",
              selectedIsReference
                ? "border-cool/40 bg-cool/10 text-cool hover:bg-cool/15"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
              "disabled:cursor-not-allowed disabled:opacity-50",
              controlFocusClass
            )}
          >
            <Target size={15} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {selectedIsReference ? bt("선택 레이어 참조 해제", "Stop using this layer as a reference") : bt("선택 레이어를 참조로 설정", "Use this layer as a reference")}
            </span>
            <span className="shrink-0 font-mono text-xs tabular-nums opacity-75">
              {safeReferenceLayerCount}
            </span>
          </button>
        ) : null}

        <p className="flex min-w-0 items-start gap-2 border-y border-line/60 py-2.5 text-xs leading-relaxed text-fg-3">
          <Info size={14} className="mt-0.5 shrink-0 text-cool" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {bt("‘표시 래스터’는 보이는 래스터 원본만 합성하고 편집 대상은 빼요. 필터, 마스크, 기울임 변형, 혼합 모드, 아래 레이어 클리핑, 페이지 색보정은 아직 참조 이미지에 굽지 않아요.", "“Visible images” combines the original images you can see, without the one you're editing. Filters, masks, slant, blend modes, clipping, and page color aren't part of the reference yet.")}
          </span>
        </p>

        </>}
        {statusMessage || diagnostics || busy ? (
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={cx(
              "min-w-0 rounded-lg border px-3 py-2 text-xs leading-relaxed",
              busy
                ? "border-line bg-card text-fg-2"
                : diagnostics?.status === "applied"
                ? "border-good/30 bg-good/10 text-good"
                : diagnostics?.status === "leak-guarded"
                  ? "border-warn/35 bg-warn/10 text-warn"
                  : "border-line bg-card text-fg-2"
            )}
          >
            <div className="flex min-w-0 items-start gap-2">
              {busy ? (
                <Loader2
                  size={14}
                  className="mt-0.5 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : diagnostics?.status === "leak-guarded" ? (
                <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              ) : (
                <PaintBucket size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">
                {statusMessage ??
                  (busy
                    ? bt("영역을 계산하고 있어요.", "Finding the area to fill.")
                    : diagnostics
                      ? bt(DIAGNOSTIC_STATUS_LABELS[diagnostics.status], FILL_STATUS_EN[diagnostics.status])
                      : null)}
              </span>
            </div>
            {diagnostics ? (
              <dl className="mt-2 flex min-w-0 flex-wrap gap-x-3 gap-y-1 border-t border-current/15 pt-2 font-mono text-xs tabular-nums">
                <div className="flex gap-1">
                  <dt className="font-sans opacity-75">{hasAccumulatedPreview ? bt("이번 적용", "This fill") : bt("적용", "Filled")}</dt>
                  <dd>{formatPixelCount(diagnostics.paintedPixelCount)}px</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="font-sans opacity-75">
                    {diagnostics.leakGuard.triggered ? bt("검사 면적", "Checked area") : bt("최종 면적", "Filled area")}
                  </dt>
                  <dd>
                    {formatPercent(
                      diagnostics.leakGuard.triggered
                        ? diagnostics.matched.areaRatio
                        : diagnostics.final.areaRatio
                    )}
                  </dd>
                </div>
                <div className="flex gap-1">
                  <dt className="font-sans opacity-75">{bt("참조", "Reference")}</dt>
                  <dd>{diagnostics.referenceSource === "reference-image" ? bt("합성", "Combined") : bt("대상", "This layer")}</dd>
                </div>
                {diagnostics.final.touchesCanvasEdge ? (
                  <div className="flex gap-1">
                    <dt className="font-sans opacity-75">{bt("경계", "Edge")}</dt>
                    <dd>{bt("캔버스 접촉", "Touches the canvas edge")}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
