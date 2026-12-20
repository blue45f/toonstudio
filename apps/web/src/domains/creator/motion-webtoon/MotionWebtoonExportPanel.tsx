/**
 * 모션 웹툰 내보내기 패널.
 *
 * 형식(GIF·MP4·WebM), 프레임레이트, 숏폼 화면비 프리셋(`9:16`·`3:4`·`1:1`), 오디오 트랙 멀티플렉싱,
 * 플랫폼 세이프존 기반 대사 자막 번인(Burn-in) 및 동반 `.srt`·`.vtt`·`.csv`(프로덕션 큐시트) 번들 생성과
 * 양방향 큐시트 CSV 재임포트를 제공한다.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getLang } from "@/shared/lib/i18n-core";

import {
  MotionWebtoonCueSheetImportBar,
  type CueSheetAppliedPayload,
} from "./MotionWebtoonCueSheetImportBar";
import {
  DEFAULT_MOTION_ASPECT_RATIO,
  MOTION_ASPECT_RATIO_IDS,
  getMotionAspectRatioPreset,
  resolveMotionExportDimensions,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import {
  DEFAULT_CAPTION_STYLE,
  type CaptionLanguage,
  type CaptionStyle,
} from "./motion-webtoon-captions";
import {
  exportMotionEpisode,
  MotionExportImageError,
  type MotionExportFormat,
  type MotionExportPlan,
} from "./motion-webtoon-export";
import { MOTION_WEBTOON_UI_LABELS as L } from "./motion-webtoon-labels";
import type { MotionEpisode } from "./motion-webtoon-model";
import { useMotionCustomBgm, type MotionCustomBgmPcm } from "./motion-webtoon-flow-music";
import { useMotionCloudDialogue } from "./use-motion-cloud-dialogue";
import { MotionCloudDialogueControls } from "./MotionCloudDialogueControls";

export interface MotionWebtoonExportPanelProps {
  readonly episode: MotionEpisode;
  readonly onEpisodeChange?: (next: MotionEpisode) => void;
  readonly captionStyle?: CaptionStyle;
  readonly aspectRatio?: MotionAspectRatioId;
  readonly onAspectRatioChange?: (next: MotionAspectRatioId) => void;
  readonly customBgmAudio?: MotionCustomBgmPcm | null;
  readonly onCueSheetSessionImport?: (session: {
    readonly aspectRatio: MotionAspectRatioId | null;
    readonly scrollRig: CueSheetAppliedPayload["importedScrollRig"];
    readonly syncPacing: CueSheetAppliedPayload["importedSyncPacing"];
  }) => void;
}

interface ExportDoneState {
  readonly kind: "done";
  readonly url: string;
  readonly fileName: string;
  readonly plan: MotionExportPlan;
  readonly aspectRatio: MotionAspectRatioId;
  readonly width: number;
  readonly height: number;
  readonly audioMuxed: boolean;
  readonly wavUrl: string | null;
  readonly wavFileName: string | null;
  readonly captionsBurnedIn: boolean;
  readonly captionCueCount: number;
  readonly srtUrl: string | null;
  readonly srtFileName: string | null;
  readonly vttUrl: string | null;
  readonly vttFileName: string | null;
  readonly cueSheetCsvUrl: string | null;
  readonly cueSheetCsvFileName: string | null;
}

type ExportStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "working"; readonly ratio: number }
  | ExportDoneState
  | { readonly kind: "error"; readonly message: string };

const FORMAT_OPTIONS: readonly { id: MotionExportFormat; label: string }[] = [
  { id: "mp4", label: "MP4" },
  { id: "webm", label: "WebM" },
  { id: "gif", label: "GIF" },
];

const FPS_OPTIONS: readonly number[] = [12, 24, 30];

function resolveCaptionLang(): CaptionLanguage {
  return getLang().toLowerCase().startsWith("en") ? "en" : "ko";
}

function triggerAnchorDownload(url: string, fileName: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
}

export function MotionWebtoonExportPanel(props: MotionWebtoonExportPanelProps): JSX.Element {
  const {
    episode,
    onEpisodeChange,
    captionStyle = DEFAULT_CAPTION_STYLE,
    aspectRatio: controlledAspectRatio,
    onAspectRatioChange,
    onCueSheetSessionImport,
  } = props;
  const t = useBilingual("motion-webtoon");
  const dialogue = useMotionCloudDialogue(episode);
  const contextCustomBgm = useMotionCustomBgm();
  const activeCustomBgm = props.customBgmAudio !== undefined ? props.customBgmAudio : contextCustomBgm;
  const customBgmKey = activeCustomBgm ? `${activeCustomBgm.receipt.sha256Hex}:${activeCustomBgm.gain}` : "";
  const exportScope = useRef({ episode, key: `${dialogue.key}|${customBgmKey}`, revision: 0, mounted: true });
  if (exportScope.current.episode !== episode || exportScope.current.key !== `${dialogue.key}|${customBgmKey}`) {
    exportScope.current = { ...exportScope.current, episode, key: `${dialogue.key}|${customBgmKey}`, revision: exportScope.current.revision + 1 };
  }
  const [format, setFormat] = useState<MotionExportFormat>("mp4");
  const [fps, setFps] = useState(24);
  const [localAspectRatio, setLocalAspectRatio] = useState<MotionAspectRatioId>(
    DEFAULT_MOTION_ASPECT_RATIO,
  );
  const aspectRatio = controlledAspectRatio ?? localAspectRatio;
  const setAspectRatio = (next: MotionAspectRatioId) => {
    setLocalAspectRatio(next);
    onAspectRatioChange?.(next);
  };

  const [includeAudio, setIncludeAudio] = useState(true);
  const [burnInCaptions, setBurnInCaptions] = useState(true);
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const activeUrlsRef = useRef<string[]>([]);

  const targetDims = resolveMotionExportDimensions(format, aspectRatio);
  const activePreset = getMotionAspectRatioPreset(aspectRatio);

  const revokeUrls = (): void => {
    for (const url of activeUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeUrlsRef.current = [];
  };

  useEffect(() => {
    exportScope.current.mounted = true;
    return () => {
      exportScope.current.mounted = false;
      for (const url of activeUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      activeUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    for (const url of activeUrlsRef.current) URL.revokeObjectURL(url);
    activeUrlsRef.current = [];
    setStatus({ kind: "idle" });
  }, [episode, dialogue.key, customBgmKey]);

  const registerBlobUrl = (blob: Blob | null): string | null => {
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    activeUrlsRef.current.push(url);
    return url;
  };

  const startExport = async (): Promise<void> => {
    const revision = ++exportScope.current.revision;
    const isCurrent = () => exportScope.current.mounted && exportScope.current.revision === revision;
    revokeUrls();
    setStatus({ kind: "working", ratio: 0 });
    try {
      const outcome = await exportMotionEpisode(episode, {
        format,
        fps,
        aspectRatio,
        includeAudio,
        dialogueAudio: dialogue.audio,
        customBgmAudio: activeCustomBgm,
        burnInCaptions,
        includeSubtitles: true,
        includeCueSheetCsv: true,
        captionStyle,
        captionLang: resolveCaptionLang(),
        onProgress: (ratio) => { if (isCurrent()) setStatus({ kind: "working", ratio }); },
      });
      if (!isCurrent()) return;
      const url = registerBlobUrl(outcome.blob)!;
      const wavUrl = registerBlobUrl(outcome.wavBlob);
      const srtUrl = registerBlobUrl(outcome.srtBlob);
      const vttUrl = registerBlobUrl(outcome.vttBlob);
      const cueSheetCsvUrl = registerBlobUrl(outcome.cueSheetCsvBlob);

      setStatus({
        kind: "done",
        url,
        fileName: outcome.fileName,
        plan: outcome.plan,
        aspectRatio: outcome.aspectRatio,
        width: outcome.width,
        height: outcome.height,
        audioMuxed: outcome.audioMuxed,
        wavUrl,
        wavFileName: outcome.wavFileName,
        captionsBurnedIn: outcome.captionsBurnedIn,
        captionCueCount: outcome.captionCueCount,
        srtUrl,
        srtFileName: outcome.srtFileName,
        vttUrl,
        vttFileName: outcome.vttFileName,
        cueSheetCsvUrl,
        cueSheetCsvFileName: outcome.cueSheetCsvFileName,
      });
    } catch (error) {
      if (!isCurrent()) return;
      setStatus({
        kind: "error",
        message:
          error instanceof MotionExportImageError
            ? formatI18nTemplate(
                t(
                  "컷 {v0}의 이미지를 불러오지 못했어요. 이 컷의 이미지를 다시 골라 주세요.",
                  "We couldn't load the image for cut {v0}. Choose its image again.",
                ),
                { v0: String(error.cutNumber) },
              )
            : error instanceof Error
              ? error.message
              : t(L.exportFailed.titleKo, L.exportFailed.titleEn),
      });
    }
  };

  const handleDownloadBundle = (done: ExportDoneState) => {
    triggerAnchorDownload(done.url, done.fileName);
    if (done.wavUrl && done.wavFileName) {
      triggerAnchorDownload(done.wavUrl, done.wavFileName);
    }
    if (done.srtUrl && done.srtFileName) {
      triggerAnchorDownload(done.srtUrl, done.srtFileName);
    }
    if (done.vttUrl && done.vttFileName) {
      triggerAnchorDownload(done.vttUrl, done.vttFileName);
    }
    if (done.cueSheetCsvUrl && done.cueSheetCsvFileName) {
      triggerAnchorDownload(done.cueSheetCsvUrl, done.cueSheetCsvFileName);
    }
  };

  const working = status.kind === "working";
  const noCuts = episode.cuts.length === 0;

  return (
    <section
      className="mw-panel [word-break:keep-all]"
      aria-label={t(L.exportTitle.titleKo, L.exportTitle.titleEn)}
    >
      <div className="mw-panel-head">
        <h2>{t(L.exportTitle.titleKo, L.exportTitle.titleEn)}</h2>
        <span
          data-testid="mw-export-resolution-badge"
          className="font-mono text-xs font-semibold tabular-nums text-accent"
        >
          {activePreset.id} · {targetDims.width}×{targetDims.height}
        </span>
      </div>
      <p className="mw-export-status">{t(L.exportDesc.titleKo, L.exportDesc.titleEn)}</p>
      <div className="mw-export-row">
        <label className="mw-field">
          <span>{t(L.exportFormatLabel.titleKo, L.exportFormatLabel.titleEn)}</span>
          <select
            data-testid="mw-export-format-select"
            value={format}
            disabled={working}
            onChange={(e) => setFormat(e.target.value as MotionExportFormat)}
            className="min-h-11"
          >
            {FORMAT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="mw-field">
          <span>{t("화면비", "Aspect")}</span>
          <select
            data-testid="mw-export-aspect-select"
            value={aspectRatio}
            disabled={working}
            onChange={(e) => setAspectRatio(e.target.value as MotionAspectRatioId)}
            className="min-h-11"
          >
            {MOTION_ASPECT_RATIO_IDS.map((id) => {
              const preset = getMotionAspectRatioPreset(id);
              return (
                <option key={id} value={id}>
                  {t(preset.titleKo, preset.titleEn)}
                </option>
              );
            })}
          </select>
        </label>
        <label className="mw-field">
          <span>{t(L.exportFpsLabel.titleKo, L.exportFpsLabel.titleEn)}</span>
          <select
            data-testid="mw-export-fps-select"
            value={fps}
            disabled={working}
            onChange={(e) => setFps(Number(e.target.value))}
            className="min-h-11"
          >
            {FPS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option} fps
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-testid="mw-export-start-btn"
          className="mw-btn mw-btn-primary min-h-11!"
          disabled={working || noCuts || dialogue.kind === "generating" || (dialogue.signedIn && dialogue.kind === "loading" && !dialogue.validationIssue && !dialogue.preferencesIssue)}
          onClick={() => void startExport()}
        >
          {working
            ? t(L.exportWorking.titleKo, L.exportWorking.titleEn)
            : t(L.exportStart.titleKo, L.exportStart.titleEn)}
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          data-testid="mw-export-include-audio-toggle"
          aria-pressed={includeAudio}
          disabled={working}
          onClick={() => setIncludeAudio((prev) => !prev)}
          className={`mw-btn min-h-11! w-full text-xs font-semibold ${
            includeAudio ? "border-accent text-accent" : "text-fg-3"
          }`}
        >
          {includeAudio
            ? t(
                "음악·효과음·생성한 대사 함께 저장 (영상 + .wav)",
                "Include music, effects and generated dialogue (video + .wav)",
              )
            : t("오디오 제외 (무음 영상만 내보내기)", "Audio track OFF (silent video only)")}
        </button>

        <MotionCloudDialogueControls episode={episode} controller={dialogue} disabled={working} />

        {includeAudio && activeCustomBgm && (
          <p
            data-testid="mw-export-custom-bgm-badge"
            className="m-0 rounded-lg border border-accent/40 bg-panel px-2.5 py-1.5 text-xs font-semibold text-accent tabular-nums [word-break:keep-all]"
          >
            {t(
              `Flow Music 커스텀 BGM 연결됨: ${activeCustomBgm.receipt.fileName} (${activeCustomBgm.durationSec.toFixed(1)}초 · 상업 권리 확인 필요)`,
              `Flow Music custom BGM active: ${activeCustomBgm.receipt.fileName} (${activeCustomBgm.durationSec.toFixed(1)}s · commercial rights check required)`,
            )}
          </p>
        )}

        <button
          type="button"
          data-testid="mw-export-burnin-captions-toggle"
          aria-pressed={burnInCaptions}
          disabled={working}
          onClick={() => setBurnInCaptions((prev) => !prev)}
          className={`mw-btn min-h-11! w-full text-xs font-semibold ${
            burnInCaptions ? "border-accent text-accent" : "text-fg-3"
          }`}
        >
          {burnInCaptions
            ? t(
                "영상 화면에 자막 직접 새기기 켜짐 (+ .srt·.vtt·.csv 자막 파일)",
                "Burn captions into video ON (+ .srt/.vtt/.csv sidecars)",
              )
            : t(
                "화면에 자막을 새기지 않고 자막 파일(.srt·.vtt·.csv)만 따로 저장",
                "Burn captions OFF (.srt/.vtt/.csv sidecars only)",
              )}
        </button>
      </div>

      {noCuts && (
        <p className="mw-export-status">{t(L.exportNoCuts.titleKo, L.exportNoCuts.titleEn)}</p>
      )}

      {status.kind === "working" && (
        <progress
          className="mw-export-progress"
          value={Math.round(status.ratio * 100)}
          max={100}
          aria-label={t(L.exportWorking.titleKo, L.exportWorking.titleEn)}
        />
      )}

      {status.kind === "done" && (
        <div className="flex flex-col gap-1.5" role="status">
          <p data-testid="mw-export-done-summary" className="mw-export-status">
            {t(L.exportDone.titleKo, L.exportDone.titleEn)}{" "}
            {t(status.plan.reasonKo, status.plan.reasonEn)}
            {` · ${status.aspectRatio} (${status.width}×${status.height})`}
            {status.audioMuxed
              ? t(" · 오디오 합치기 완료", " · Audio track included")
              : ""}
            {status.captionsBurnedIn
              ? t(
                  ` · 화면 자막 ${status.captionCueCount}개 새김 완료`,
                  ` · ${status.captionCueCount} safe-zone subtitles burned in`,
                )
              : ""}
          </p>
          <a
            data-testid="mw-export-download-video"
            className="mw-export-download"
            href={status.url}
            download={status.fileName}
          >
            {t(L.exportDownload.titleKo, L.exportDownload.titleEn)} — {status.fileName}
          </a>
          {status.wavUrl && status.wavFileName && (
            <a
              data-testid="mw-export-download-wav"
              className="mw-export-download text-xs"
              href={status.wavUrl}
              download={status.wavFileName}
            >
              {t("오디오 마스터(.wav) 내려받기", "Download audio master (.wav)")} —{" "}
              {status.wavFileName}
            </a>
          )}
          {status.srtUrl && status.srtFileName && (
            <a
              data-testid="mw-export-download-srt"
              className="mw-export-download text-xs"
              href={status.srtUrl}
              download={status.srtFileName}
            >
              {t("자막 사이드카(.srt) 내려받기", "Download subtitles (.srt)")} —{" "}
              {status.srtFileName}
            </a>
          )}
          {status.vttUrl && status.vttFileName && (
            <a
              data-testid="mw-export-download-vtt"
              className="mw-export-download text-xs"
              href={status.vttUrl}
              download={status.vttFileName}
            >
              {t("웹 자막(.vtt) 내려받기", "Download WebVTT (.vtt)")} — {status.vttFileName}
            </a>
          )}
          {status.cueSheetCsvUrl && status.cueSheetCsvFileName && (
            <a
              data-testid="mw-export-download-cuesheet-csv"
              className="mw-export-download text-xs"
              href={status.cueSheetCsvUrl}
              download={status.cueSheetCsvFileName}
            >
              {t("연출·포커스 큐시트(.csv) 내려받기", "Download production cue-sheet (.csv)")} —{" "}
              {status.cueSheetCsvFileName}
            </a>
          )}
          {(status.wavUrl || status.srtUrl || status.vttUrl || status.cueSheetCsvUrl) && (
            <button
              type="button"
              data-testid="mw-export-download-bundle-btn"
              onClick={() => handleDownloadBundle(status)}
              className="mw-btn mw-btn-primary min-h-11! mt-1 w-full text-xs font-semibold"
            >
              {t(
                "패키지 일괄 내려받기 (영상 + 오디오 + 자막 + 큐시트)",
                "Download all package files (video + audio + subtitles + cue-sheet)",
              )}
            </button>
          )}
        </div>
      )}

      {status.kind === "error" && (
        <p className="mw-export-error" role="alert">
          {status.message}
        </p>
      )}

      {onEpisodeChange && (
        <MotionWebtoonCueSheetImportBar
          episode={episode}
          aspectRatio={aspectRatio}
          onApplyImport={(payload) => {
            onEpisodeChange(payload.episode);
            if (payload.importedAspectRatio) {
              setLocalAspectRatio(payload.importedAspectRatio);
            }
            if (onCueSheetSessionImport) {
              onCueSheetSessionImport({
                aspectRatio: payload.importedAspectRatio,
                scrollRig: payload.importedScrollRig,
                syncPacing: payload.importedSyncPacing,
              });
            } else if (payload.importedAspectRatio) {
              onAspectRatioChange?.(payload.importedAspectRatio);
            }
          }}
        />
      )}
    </section>
  );
}
