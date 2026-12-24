import { useId, useMemo } from "react";

import {
  describeStudioStabilizerLatency,
  normalizeStudioStabilizerMode,
  STUDIO_STABILIZER_MODES,
  type StudioStabilizerMode,
} from "../brush/studio-stroke-stabilizer";
import {
  findMatchingStudioStabilizerStrengthPreset,
  simulateStudioFastFlickPreview,
  STUDIO_STABILIZER_STRENGTH_PRESETS,
} from "../brush/studio-stroke-stabilizer-fast-flick";
import {
  findActiveStudioStabilizerPreset,
  isStudioStabilizerPresetId,
  resolveStudioStabilizerPreset,
  STUDIO_STABILIZER_PRESETS,
} from "../brush/studio-stroke-stabilizer-presets";
import { STUDIO_STABILIZER_PRESET_COPY_KEYS } from "../brush/studio-stroke-stabilizer-preset-i18n";
import { STABILIZER_MAX } from "../brush/brush";
import { brushSummaryWord } from "../brush/brush-summary-words";

import { cx } from "@/shared/lib/cx";
import { useT } from "@/shared/lib/i18n";
import { resolveVectorMagnetRadiusPx } from "../vector/studio-vector-magnet-snap";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioLineCorrectionControlsProps {
  stabilizer: number;
  onStabilizerChange: (value: number) => void;
  mode: StudioStabilizerMode;
  onModeChange: (value: StudioStabilizerMode) => void;
  postCorrection: number;
  onPostCorrectionChange: (value: number) => void;
  preserveCorners: boolean;
  onPreserveCornersChange: (value: boolean) => void;
  vectorMagnetEnabled?: boolean;
  onVectorMagnetEnabledChange?: (value: boolean) => void;
  vectorMagnetPower?: number;
  onVectorMagnetPowerChange?: (value: number) => void;
  density?: "compact" | "touch";
  className?: string;
}

export function StudioLineCorrectionControls({
  stabilizer,
  onStabilizerChange,
  mode,
  onModeChange,
  postCorrection,
  onPostCorrectionChange,
  preserveCorners,
  onPreserveCornersChange,
  vectorMagnetEnabled = false,
  onVectorMagnetEnabledChange,
  vectorMagnetPower = 12,
  onVectorMagnetPowerChange,
  density = "compact",
  className,
}: StudioLineCorrectionControlsProps) {
  const bt = useBilingual("studio.lineCorrection");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const t = useT();
  const descriptionId = useId();
  const latencyDescriptionId = useId();
  const touch = density === "touch";
  const selectedMode = STUDIO_STABILIZER_MODES.find((candidate) => candidate.id === mode)
    ?? STUDIO_STABILIZER_MODES[1];
  const latency = describeStudioStabilizerLatency(selectedMode.id, stabilizer);
  const instantResponseActive = selectedMode.id === "standard" && stabilizer <= 0;
  const latencyTone = latency.kind === "instant"
    ? "border-good/35 bg-good/10 text-good"
    : latency.kind === "guided" || (latency.estimatedMs !== null && latency.estimatedMs >= 75)
      ? "border-warn/35 bg-warn/10 text-warn"
      : "border-cool/30 bg-cool/10 text-cool";
  const activePreset = findMatchingStudioStabilizerStrengthPreset(mode, stabilizer, postCorrection);
  const activeStabilizerPreset = findActiveStudioStabilizerPreset(mode, stabilizer);
  const modeId = normalizeStudioStabilizerMode(mode);
  const flickPreview = useMemo(() => simulateStudioFastFlickPreview(modeId, stabilizer), [modeId, stabilizer]);
  const rawSvgPath = flickPreview.rawPoints
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const fullCommittedPoints = [
    ...flickPreview.stabilizedPoints,
    ...flickPreview.catchupSamples.map((sample): readonly [number, number] => [sample.x, sample.y]),
  ];
  const committedSvgPath = fullCommittedPoints
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const rawEndpoint = flickPreview.rawPoints.at(-1) ?? [150, 18];

  const strengthPresetGroup = (
    <div
      className={cx("grid grid-cols-5 gap-1", touch && "gap-1.5")}
      role="group"
      aria-label={bt("선 보정 강도 프리셋", "Line correction strength")}
    >
      {STUDIO_STABILIZER_STRENGTH_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={activePreset === preset.id}
          data-studio-stabilizer-strength-preset={preset.id}
          onClick={() => {
            onModeChange(preset.mode);
            onStabilizerChange(preset.stabilizer);
            onPostCorrectionChange(preset.postCorrection);
          }}
          className={cx(
            "rounded-lg border px-1 font-semibold transition-colors",
            touch ? "min-h-11 text-xs" : "min-h-7 text-xs",
            activePreset === preset.id
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-card text-fg-2 hover:border-accent/45 hover:bg-raised"
          )}
        >
          {touch ? bt(preset.label, preset.labelEn[0]) : bt(preset.shortLabel, preset.labelEn[1])}
        </button>
      ))}
    </div>
  );

  const detailedControls = (
    <div className={cx("space-y-2.5", touch && "pt-2")}>
      <label className={cx("flex items-center justify-between gap-3 text-fg-3", touch ? "min-h-11 text-xs" : "text-xs")}>
        <span className="shrink-0">{bt("보정 프리셋", "Preset")}</span>
        <select
          value={activeStabilizerPreset?.id ?? ""}
          onChange={(event) => {
            if (!isStudioStabilizerPresetId(event.target.value)) return;
            const preset = resolveStudioStabilizerPreset(event.target.value);
            onModeChange(preset.mode);
            onStabilizerChange(preset.strength);
          }}
          aria-label={bt("선 보정 프리셋", "Line correction preset")}
          className={cx(
            "min-w-0 rounded-lg border border-line bg-card px-2 text-fg outline-none focus:border-accent",
            touch ? "min-h-11 flex-1 text-xs" : "min-h-9 w-32 text-xs"
          )}
        >
          <option value="">{bt("직접 설정", "Custom")}</option>
          {STUDIO_STABILIZER_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {t(STUDIO_STABILIZER_PRESET_COPY_KEYS[preset.id].label, preset.label)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs leading-relaxed text-fg-3">
        {activeStabilizerPreset
          ? t(STUDIO_STABILIZER_PRESET_COPY_KEYS[activeStabilizerPreset.id].description, activeStabilizerPreset.description)
          : bt("프리셋을 고르면 보정 방식과 강도가 목적에 맞게 한 번에 바뀌어요.", "Pick a preset to set the method and strength together.")}
      </p>

      <label className={cx("flex items-center justify-between gap-2 text-fg-3", touch ? "text-xs" : "text-xs")}>
        <span>{bt("입력 선 보정", "While drawing")}</span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
          <input
            type="range"
            min={0}
            max={STABILIZER_MAX}
            step={1}
            value={stabilizer}
            onChange={(event) => onStabilizerChange(Number(event.target.value))}
            aria-label={bt("입력 선 보정 강도", "Correction strength while drawing")}
            aria-describedby={latencyDescriptionId}
            className={cx("cursor-pointer accent-accent", touch ? "h-11 w-full max-w-52" : "w-24")}
          />
          <span className="min-w-5 text-right tabular-nums" data-testid="stabilizer-strength-readout">
            {activeStabilizerPreset?.speedSamples
              ? say("느림 {slow} · 빠름 {fast}", "Slow {slow} · Fast {fast}", { slow: activeStabilizerPreset.speedSamples.slow, fast: activeStabilizerPreset.speedSamples.fast })
              : stabilizer}
          </span>
        </span>
      </label>

      <label className={cx("flex items-center justify-between gap-3 text-fg-3", touch ? "min-h-11 text-xs" : "text-xs")}>
        <span className="shrink-0">{bt("보정 방식", "Method")}</span>
        <select
          value={mode}
          onChange={(event) => onModeChange(event.target.value as StudioStabilizerMode)}
          aria-describedby={`${descriptionId} ${latencyDescriptionId}`}
          className={cx(
            "min-w-0 rounded-lg border border-line bg-card px-2 text-fg outline-none focus:border-accent",
            touch ? "min-h-11 flex-1 text-xs" : "min-h-9 w-32 text-xs"
          )}
        >
          {STUDIO_STABILIZER_MODES.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>{brushSummaryWord(bt, candidate.label)}</option>
          ))}
        </select>
      </label>
      <p id={descriptionId} className="text-xs leading-relaxed text-fg-3">
        {brushSummaryWord(bt, selectedMode.description)}
      </p>

      <div
        role="group"
        aria-label={bt("입력 반응 예상", "Expected response")}
        className={cx("flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2", latencyTone)}
      >
        <span className="min-w-0">
          <span className="block text-xs font-bold tabular-nums">{latency.kind === "estimated" ? say("약 {ms}ms", "About {ms}ms", { ms: latency.estimatedMs ?? 0 }) : brushSummaryWord(bt, latency.label)}</span>
          <span id={latencyDescriptionId} className="block text-xs leading-relaxed text-fg-3">
            {brushSummaryWord(bt, latency.description)}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            onModeChange("standard");
            onStabilizerChange(0);
          }}
          disabled={instantResponseActive}
          aria-pressed={instantResponseActive}
          aria-describedby={latencyDescriptionId}
          aria-label={instantResponseActive
            ? bt("즉시 반응 사용 중", "Instant response is on")
            : bt("즉시 반응: 고정 주기 모드와 입력 보정 0으로 전환", "Instant response: switch to the steady method with no correction")}
          className={cx(
            "inline-flex shrink-0 items-center justify-center rounded-lg border border-line bg-card px-2.5 font-semibold text-fg-2 transition-colors",
            "hover:border-accent/45 hover:bg-raised hover:text-fg disabled:cursor-default disabled:border-good/30 disabled:bg-good/10 disabled:text-good",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            touch ? "min-h-11 text-xs" : "min-h-8 text-xs"
          )}
        >
          {bt("즉시 반응", "Instant")}
        </button>
      </div>

      <label className={cx("flex items-center justify-between gap-2 text-fg-3", touch ? "text-xs" : "text-xs")}>
        <span title={bt("펜을 뗀 뒤 좌표를 한 번 더 다듬어요.", "Smooths the line once more after you lift the pen.")}>{bt("그린 후 보정", "After drawing")}</span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
          <input
            type="range"
            min={0}
            max={STABILIZER_MAX}
            step={1}
            value={postCorrection}
            onChange={(event) => onPostCorrectionChange(Number(event.target.value))}
            aria-label={bt("그린 후 선 보정 강도", "Correction strength after drawing")}
            className={cx("cursor-pointer accent-accent", touch ? "h-11 w-full max-w-52" : "w-24")}
          />
          <span className="w-5 text-right tabular-nums">{postCorrection}</span>
        </span>
      </label>

      <label className={cx(
        "flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-card/45 px-2.5 text-fg-2",
        touch ? "min-h-11 text-xs" : "min-h-8 text-xs"
      )}>
        <span>
          <span className="block font-medium">{bt("각진 선 보존", "Keep corners sharp")}</span>
          {touch ? <span className="block text-xs leading-relaxed text-fg-3">{bt("말풍선·의상 모서리가 둥글어지는 것을 방지", "Keeps balloon and clothing corners from rounding off")}</span> : null}
        </span>
        <input
          type="checkbox"
          checked={preserveCorners}
          onChange={(event) => onPreserveCornersChange(event.target.checked)}
          className={cx("shrink-0 rounded accent-accent", touch ? "size-5" : "size-4")}
        />
      </label>

      {onVectorMagnetEnabledChange ? (
        <div className="space-y-1.5 rounded-lg bg-card/45 px-2.5 py-2 text-xs text-fg-2 [word-break:keep-all]">
          <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2">
            <span className="font-medium">{bt("벡터 끝점 자석 결합", "Snap vector ends together")}</span>
            <input
              type="checkbox"
              aria-label={bt("벡터 끝점 자석 결합", "Snap vector ends together")}
              checked={vectorMagnetEnabled}
              onChange={(event) => onVectorMagnetEnabledChange(event.target.checked)}
              className={cx("shrink-0 rounded accent-accent", touch ? "size-5" : "size-4")}
            />
          </label>
          {vectorMagnetEnabled && onVectorMagnetPowerChange ? (
            <label className="flex items-center justify-between gap-2 text-fg-3">
              <span>{bt("자석 흡착 반경", "Snap distance")}</span>
              <span className="flex items-center gap-1.5">
                <input
                  type="range"
                  aria-label={bt("자석 흡착 반경", "Snap distance")}
                  min={0}
                  max={100}
                  step={5}
                  value={vectorMagnetPower}
                  onChange={(event) => onVectorMagnetPowerChange(Number(event.target.value))}
                  className="w-24 cursor-pointer accent-accent"
                />
                <span className="w-12 text-right tabular-nums">
                  {Math.round(resolveVectorMagnetRadiusPx({ useVectorMagnet: vectorMagnetEnabled, magnetPower: vectorMagnetPower }))}px
                </span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  return (
    <section
      aria-label={bt("선 보정", "Line correction")}
      className={cx("border-t border-line/35", touch ? "mt-2.5 space-y-2.5 pt-2.5" : "space-y-2 pt-2", className)}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cx("font-semibold text-fg-2", touch ? "text-xs" : "text-xs")} title={bt("손떨림을 줄여 부드러운 곡선으로 다듬어요", "Steadies your hand for smoother curves")}>{bt("선 보정 (손떨림 다듬기)", "Line correction (steady hand)")}</span>
        <span className="text-xs tabular-nums text-fg-3">{say("보정 {drawing} · 마무리 {after}", "Drawing {drawing} · After {after}", { drawing: stabilizer, after: postCorrection })}</span>
      </div>

      {touch ? (
        <>
          <p className="text-xs leading-relaxed text-fg-3">{bt("흔들림을 얼마나 부드럽게 다듬을지 먼저 고르세요.", "First pick how much to steady your lines.")}</p>
          {strengthPresetGroup}
          <details className="rounded-lg border border-line bg-card/35 px-2.5">
            <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-fg-2">
              {bt("세부 선 보정 설정", "More line correction settings")}
            </summary>
            {detailedControls}
          </details>
        </>
      ) : (
        <>
          {strengthPresetGroup}
          {detailedControls}
        </>
      )}

      <div
        data-studio-stabilizer-flick-preview="true"
        aria-label={bt("빠른 손동작 끝점·필압 보존 미리보기", "Preview: quick flicks keep their end point and pressure")}
        className="rounded-lg border border-line/65 bg-card/55 px-2.5 py-2"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-fg-2">{bt("빠른 손동작 끝점·필압 보존", "Quick flicks keep their ends")}</span>
          <span className="tabular-nums text-good">
            {say("끝점 오차 {gap}px · 끝 필압 {pressure}%", "End off by {gap}px · End pressure {pressure}%", { gap: flickPreview.endpointErrorPx.toFixed(1), pressure: Math.round(flickPreview.preservedEndPressure * 100) })}
          </span>
        </div>
        <svg
          viewBox="0 0 160 44"
          className="mt-1.5 h-10 w-full overflow-visible rounded bg-raised/55"
          aria-hidden="true"
        >
          <path
            d={rawSvgPath}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.28}
            strokeDasharray="2.5 2.5"
            strokeWidth={1.25}
          />
          <path
            d={committedSvgPath}
            fill="none"
            stroke="var(--accent, #2dd4bf)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
          />
          <circle
            cx={rawEndpoint[0]}
            cy={rawEndpoint[1]}
            r={2.8}
            fill="var(--accent, #2dd4bf)"
          />
        </svg>
      </div>
    </section>
  );
}
