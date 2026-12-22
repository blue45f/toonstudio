import { ChevronDown, Download, Film, FileText, Layers, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

import { downloadBlob } from "../export/studio-export";
import { formatTimelapseTime } from "../drawing/studio-timelapse";

import { ShortformBeatAuditionStrip } from "./ShortformBeatAuditionStrip";
import { buildShortformInputFromHistory } from "./timelapse-history-stage-adapter";
import {
  evaluateShortformFrameAt,
  exportShortformSubtitlesWebVtt,
  planLocalTimelapseShortform,
} from "./timelapse-shortform-planner";
import {
  SHORTFORM_ASPECT_SPECS,
  SHORTFORM_PLATFORM_PROFILES,
  WEBTOON_PROCESS_STAGES,
  WEBTOON_PROCESS_STAGE_BY_ID,
  type ShortformAspectPreset,
  type ShortformCameraIntensity,
  type ShortformFps,
  type ShortformPlatformId,
  type WebtoonProcessStage,
} from "./timelapse-stage-types";

import type { HistorySnapshot } from "../studio-history-labels";
import type { TimelapseStepInfo } from "../workspace/timelapse";

export interface StudioTimelapseShortformPlannerProps {
  readonly title: string;
  readonly pageId: string;
  readonly history: readonly HistorySnapshot[];
  readonly steps: readonly TimelapseStepInfo[];
}

const DURATION_OPTIONS = [15, 30, 60] as const;

const INTENSITY_OPTIONS: ReadonlyArray<{
  readonly id: ShortformCameraIntensity;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "static", labelKo: "정적(모션 축소)", labelEn: "Static (Reduced)" },
  { id: "subtle", labelKo: "잔잔한 팬", labelEn: "Subtle pan" },
  { id: "balanced", labelKo: "균형", labelEn: "Balanced" },
  { id: "cinematic", labelKo: "시네마틱", labelEn: "Cinematic" },
];

const PLATFORM_IDS: readonly ShortformPlatformId[] = [
  "youtube-shorts",
  "instagram-reels",
  "x-short",
  "instagram-square",
];

function formatMbps(bps: number): string {
  return `${(bps / 1_000_000).toFixed(1)} Mbps`;
}

function sanitizeFileStem(title: string): string {
  const cleaned = title.trim().replace(/[\\/:*?"<>|]+/gu, "-");
  return cleaned || "toonstudio-shortform";
}

export function StudioTimelapseShortformPlanner({
  title,
  pageId,
  history,
  steps,
}: StudioTimelapseShortformPlannerProps) {
  const lang = useI18n((state) => state.lang);
  const isEn = !lang.toLowerCase().startsWith("ko");
  const pick = (ko: string, en: string): string => (isEn ? en : ko);

  const [aspectPreset, setAspectPreset] = useState<ShortformAspectPreset>("9:16");
  const [platform, setPlatform] = useState<ShortformPlatformId>("youtube-shorts");
  const [fps, setFps] = useState<ShortformFps>(30);
  const [targetDurationSec, setTargetDurationSec] = useState<number>(30);
  const [cameraIntensity, setCameraIntensity] = useState<ShortformCameraIntensity>("balanced");
  const [enabledStages, setEnabledStages] = useState<readonly WebtoonProcessStage[]>(() =>
    WEBTOON_PROCESS_STAGES.map((s) => s.id),
  );
  const [scrubMs, setScrubMs] = useState<number>(0);

  const enabledStageSet = useMemo(() => new Set<WebtoonProcessStage>(enabledStages), [enabledStages]);

  const plan = useMemo(() => {
    const input = buildShortformInputFromHistory({
      title,
      pageId,
      history,
      steps,
      enabledStages: enabledStageSet,
      aspectPreset,
      platform,
      fps,
      targetDurationSec,
      cameraIntensity,
      reducedMotion: cameraIntensity === "static",
    });
    return planLocalTimelapseShortform(input);
  }, [
    title,
    pageId,
    history,
    steps,
    enabledStageSet,
    aspectPreset,
    platform,
    fps,
    targetDurationSec,
    cameraIntensity,
  ]);

  const effectiveScrubMs = Math.min(scrubMs, plan.totalDurationMs);
  const currentFrame = useMemo(
    () => evaluateShortformFrameAt(plan, effectiveScrubMs),
    [plan, effectiveScrubMs],
  );

  function handleAspectChange(nextAspect: ShortformAspectPreset) {
    setAspectPreset(nextAspect);
    if (nextAspect === "1:1") {
      setPlatform("instagram-square");
    } else if (platform === "instagram-square") {
      setPlatform("youtube-shorts");
    }
  }

  function handlePlatformChange(nextPlatform: ShortformPlatformId) {
    setPlatform(nextPlatform);
    setAspectPreset(SHORTFORM_PLATFORM_PROFILES[nextPlatform].defaultAspect);
  }

  function toggleStage(stageId: WebtoonProcessStage) {
    setEnabledStages((prev) => {
      if (prev.includes(stageId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== stageId);
      }
      return WEBTOON_PROCESS_STAGES.map((s) => s.id).filter(
        (id) => id === stageId || prev.includes(id),
      );
    });
  }

  function handleDownloadSubtitles() {
    const vtt = exportShortformSubtitlesWebVtt(plan.subtitleCues);
    const blob = new Blob([vtt], { type: "text/vtt;charset=utf-8" });
    downloadBlob(blob, `${sanitizeFileStem(plan.title)}-${plan.aspectPreset.replace(":", "x")}.vtt`);
  }

  function handleDownloadPlanJson() {
    const blob = new Blob([`${JSON.stringify(plan, null, 2)}\n`], {
      type: "application/json;charset=utf-8",
    });
    downloadBlob(
      blob,
      `${sanitizeFileStem(plan.title)}-${plan.aspectPreset.replace(":", "x")}-${plan.fps}fps-plan.json`,
    );
  }

  const fromLabel = currentFrame.fromStage
    ? isEn
      ? WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.fromStage].labelEn
      : WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.fromStage].labelKo
    : "-";
  const toLabel = currentFrame.toStage
    ? isEn
      ? WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.toStage].labelEn
      : WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.toStage].labelKo
    : "-";
  const isDissolving =
    currentFrame.fromStage != null &&
    currentFrame.toStage != null &&
    currentFrame.fromStage !== currentFrame.toStage &&
    currentFrame.dissolveAlpha < 0.999;

  const safeTopPct = (plan.platform.safeAreaPx.top / plan.height) * 100;
  const safeBottomPct = (plan.platform.safeAreaPx.bottom / plan.height) * 100;
  const safeLeftPct = (plan.platform.safeAreaPx.left / plan.width) * 100;
  const safeRightPct = (plan.platform.safeAreaPx.right / plan.width) * 100;

  return (
    <section
      aria-label={pick("SNS 숏폼 타임랩스 프리뷰 플래너", "SNS Shortform Timelapse Preview Planner")}
      className="flex flex-col gap-3 [word-break:keep-all]"
    >
      <ShortformBeatAuditionStrip
        aspectPreset={aspectPreset}
        fps={fps}
        targetDurationSec={targetDurationSec}
        isEn={isEn}
      />

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-2">{pick("화면 비율", "Aspect ratio")}</span>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={pick("숏폼 화면 비율 선택", "Choose shortform aspect ratio")}>
            {(["9:16", "1:1"] as const).map((ratio) => {
              const active = aspectPreset === ratio;
              const spec = SHORTFORM_ASPECT_SPECS[ratio];
              return (
                <button
                  key={ratio}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleAspectChange(ratio)}
                  className={`min-h-11 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  }`}
                >
                  <div>{ratio}</div>
                  <div className="text-xs font-normal text-fg-3 tabular-nums">
                    {spec.width}×{spec.height}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-2">{pick("프레임레이트", "Frame rate")}</span>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={pick("프레임레이트 선택", "Choose frame rate")}>
            {([30, 60] as const).map((candidateFps) => {
              const active = fps === candidateFps;
              return (
                <button
                  key={candidateFps}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFps(candidateFps)}
                  className={`min-h-11 rounded-lg border px-2 py-1.5 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none ${
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  }`}
                >
                  {candidateFps}fps
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-xs text-fg-2">
          {pick("채널 프리셋", "Platform preset")}
          <select
            value={platform}
            onChange={(e) => handlePlatformChange(e.target.value as ShortformPlatformId)}
            className="h-9 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50"
          >
            {PLATFORM_IDS.map((id) => (
              <option key={id} value={id}>
                {isEn ? SHORTFORM_PLATFORM_PROFILES[id].labelEn : SHORTFORM_PLATFORM_PROFILES[id].labelKo}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-fg-2">
          {pick("목표 길이", "Target duration")}
          <select
            value={targetDurationSec}
            onChange={(e) => setTargetDurationSec(Number(e.target.value))}
            className="h-9 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50"
          >
            {DURATION_OPTIONS.map((sec) => (
              <option key={sec} value={sec}>
                {isEn ? `${sec}s` : `${sec}초`}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-fg-2">
          {pick("카메라 연출", "Camera motion")}
          <select
            value={cameraIntensity}
            onChange={(e) => setCameraIntensity(e.target.value as ShortformCameraIntensity)}
            className="h-9 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50"
          >
            {INTENSITY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {isEn ? opt.labelEn : opt.labelKo}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-fg-2">
          <Layers size={13} aria-hidden /> {pick("포함 공정 (콘티→선화→밑색→명암→식자)", "Included stages (Storyboard→Lineart→Flat→Shading→Lettering)")}
        </span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={pick("포함 공정 단계", "Included process stages")}>
          {WEBTOON_PROCESS_STAGES.map((stage) => {
            const active = enabledStageSet.has(stage.id);
            return (
              <button
                key={stage.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleStage(stage.id)}
                className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                  active
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-3 hover:bg-raised"
                }`}
              >
                {isEn ? `0${stage.order + 1} ${stage.labelEn}` : stage.shortBadgeKo}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas p-3 sm:grid-cols-[164px_1fr]">
        <figure className="mx-auto flex w-full max-w-[164px] flex-col items-center gap-1.5">
          <div
            data-testid="shortform-preview-viewport"
            className={`relative w-full overflow-hidden rounded-lg border border-line bg-panel ${
              aspectPreset === "9:16" ? "aspect-[9/16]" : "aspect-square"
            }`}
          >
            <div
              className="pointer-events-none absolute border border-dashed border-accent/50"
              style={{
                top: `${safeTopPct}%`,
                bottom: `${safeBottomPct}%`,
                left: `${safeLeftPct}%`,
                right: `${safeRightPct}%`,
              }}
              aria-hidden
            />
            <div className="absolute inset-x-2 top-2 flex items-center justify-between rounded bg-card/90 px-1.5 py-0.5 text-xs font-semibold text-fg">
              <span>{isDissolving ? `${fromLabel} → ${toLabel}` : toLabel}</span>
              <span className="numeral text-accent tabular-nums">
                {currentFrame.camera.zoom.toFixed(2)}×
              </span>
            </div>
            <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded border border-line bg-card/80 px-2 py-1.5 text-center text-xs text-fg-2">
              <div>{pick(`컷 ${currentFrame.cutId ?? "-"}`, `Cut ${currentFrame.cutId ?? "-"}`)}</div>
              <div className="mt-0.5 text-xs text-fg-3 tabular-nums">
                {pick("크롭", "Crop")} {Math.round(currentFrame.cropRectPx.width)}×
                {Math.round(currentFrame.cropRectPx.height)}px
              </div>
              {isDissolving && (
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-raised">
                  <div
                    className="h-full bg-accent"
                    style={{ width: `${Math.round(currentFrame.dissolveAlpha * 100)}%` }}
                  />
                </div>
              )}
            </div>
            {currentFrame.activeSubtitle && (
              <div
                className="absolute inset-x-2 rounded bg-card/95 px-1.5 py-1 text-center text-xs font-medium leading-snug text-fg"
                style={{ bottom: `${Math.min(34, safeBottomPct)}%` }}
              >
                {isEn &&
                currentFrame.activeSubtitle.text ===
                  WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.activeSubtitle.stage].defaultCaptionKo
                  ? `0${WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.activeSubtitle.stage].order + 1} ${WEBTOON_PROCESS_STAGE_BY_ID[currentFrame.activeSubtitle.stage].labelEn}`
                  : currentFrame.activeSubtitle.text}
              </div>
            )}
          </div>
          <figcaption className="text-xs text-fg-3 tabular-nums">
            {pick("안전 여백", "Safe area")} · {plan.width}×{plan.height} · {plan.fps}fps
          </figcaption>
        </figure>

        <div className="flex flex-col justify-between gap-2.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs text-fg-2">
              <span className="flex items-center gap-1 font-semibold">
                <SlidersHorizontal size={13} aria-hidden /> {pick("키프레임 스크러버", "Keyframe scrubber")}
              </span>
              <span className="numeral text-xs text-fg-3 tabular-nums">
                {formatTimelapseTime(currentFrame.timeMs)} / {formatTimelapseTime(plan.totalDurationMs)} (
                #{currentFrame.frameIndex}/{plan.totalFrames})
              </span>
            </div>
            <input
              type="range"
              aria-label={pick("숏폼 타임라인 위치", "Shortform timeline position")}
              min={0}
              max={plan.totalDurationMs}
              step={Math.max(16, Math.round(1000 / plan.fps))}
              value={effectiveScrubMs}
              onChange={(e) => setScrubMs(Number(e.target.value))}
              className="w-full accent-[var(--color-accent)]"
            />
            <div className="flex flex-wrap gap-1">
              {plan.segments.map((seg) => (
                <button
                  key={seg.segmentId}
                  type="button"
                  onClick={() => setScrubMs(seg.startMs)}
                  className={`rounded border px-2 py-0.5 text-xs font-medium transition-colors motion-reduce:transition-none ${
                    currentFrame.segmentId === seg.segmentId
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-3 hover:bg-raised"
                  }`}
                >
                  {seg.isFinalShowcase
                    ? pick("완성 홀드", "Final hold")
                    : isEn
                      ? WEBTOON_PROCESS_STAGE_BY_ID[seg.toStage].labelEn
                      : WEBTOON_PROCESS_STAGE_BY_ID[seg.toStage].labelKo}
                </button>
              ))}
            </div>
          </div>

          <details className="group rounded-lg border border-line bg-card/70 px-2.5 py-0.5 text-xs">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
              <span className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <span className="font-semibold text-good">
                  {isEn ? `KRW ${plan.encodingEstimate.localCostKrw} (Browser WebM)` : `₩${plan.encodingEstimate.localCostKrw} (브라우저 WebM)`}
                </span>
                <span className="text-fg-3">· {plan.encodingEstimate.estimatedSizeLabel}</span>
                {plan.encodingEstimate.warnings.length > 0 ? (
                  <span className="rounded-full border border-warn bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warn">
                    {pick(`주의 ${plan.encodingEstimate.warnings.length}`, `Warn ${plan.encodingEstimate.warnings.length}`)}
                  </span>
                ) : null}
              </span>
              <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="space-y-2 border-t border-line/70 py-2">
              <dl className="grid grid-cols-2 gap-1.5 text-xs">
                <div>
                  <dt className="text-fg-3">{pick("예상 용량 · 비트레이트", "Est. size & bitrate")}</dt>
                  <dd className="numeral font-semibold text-fg tabular-nums">
                    {plan.encodingEstimate.estimatedSizeLabel} · {formatMbps(plan.encodingEstimate.videoBitsPerSecond)}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-3">{pick("키프레임 · 자막 큐", "Keyframes & cues")}</dt>
                  <dd className="numeral font-semibold text-fg tabular-nums">
                    {isEn ? `${plan.keyframes.length} keys · ${plan.subtitleCues.length} cues` : `${plan.keyframes.length}개 · 자막 ${plan.subtitleCues.length}줄`}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-3">{pick("예상 로컬 생성 시간", "Est. local render")}</dt>
                  <dd className="numeral font-semibold text-fg tabular-nums">
                    {isEn ? `~${plan.encodingEstimate.estimatedLocalRenderSec}s` : `약 ${plan.encodingEstimate.estimatedLocalRenderSec}초`}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-3">{pick("계산 요약", "Plan summary")}</dt>
                  <dd className="flex items-center gap-1 font-semibold text-fg-2 tabular-nums">
                    <Film size={12} aria-hidden />
                    {isEn
                      ? `${plan.cuts.length} cuts · ${plan.activeStages.length} stages · ${plan.platform.labelEn}`
                      : `${plan.cuts.length}개 컷 · ${plan.activeStages.length}단계 공정 · ${plan.platform.labelKo}`}
                  </dd>
                </div>
              </dl>
              {plan.encodingEstimate.warnings.length > 0 && (
                <ul className="space-y-0.5 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-fg-2">
                  {plan.encodingEstimate.warnings.map((warning) => (
                    <li key={warning}>• {warning}</li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleDownloadSubtitles}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised motion-reduce:transition-none"
            >
              <FileText size={13} aria-hidden /> {pick("WebVTT 자막 저장", "Export WebVTT captions")}
            </button>
            <button
              type="button"
              onClick={handleDownloadPlanJson}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/60 bg-accent-soft px-2.5 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent-soft/80 motion-reduce:transition-none"
            >
              <Download size={13} aria-hidden /> {pick("타임라인 JSON 저장", "Export timeline JSON")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
