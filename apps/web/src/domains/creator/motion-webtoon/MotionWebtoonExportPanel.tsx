/**
 * 모션 웹툰 내보내기 패널.
 *
 * 형식(GIF·MP4·WebM), 프레임레이트, 오디오 트랙(BGM·덕킹·효과음) 멀티플렉싱 여부를 골라
 * 브라우저 안에서 렌더링하고 비디오 및 마스터 .wav 내려받기 링크를 만든다.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  exportMotionEpisode,
  MotionExportImageError,
  type MotionExportFormat,
  type MotionExportPlan,
} from "./motion-webtoon-export";
import { MOTION_WEBTOON_UI_LABELS as L } from "./motion-webtoon-labels";
import type { MotionEpisode } from "./motion-webtoon-model";

export interface MotionWebtoonExportPanelProps {
  readonly episode: MotionEpisode;
}

type ExportStatus =
  | { readonly kind: "idle" }
  | { readonly kind: "working"; readonly ratio: number }
  | {
      readonly kind: "done";
      readonly url: string;
      readonly fileName: string;
      readonly plan: MotionExportPlan;
      readonly audioMuxed: boolean;
      readonly wavUrl: string | null;
      readonly wavFileName: string | null;
    }
  | { readonly kind: "error"; readonly message: string };

const FORMAT_OPTIONS: readonly { id: MotionExportFormat; label: string }[] = [
  { id: "mp4", label: "MP4" },
  { id: "webm", label: "WebM" },
  { id: "gif", label: "GIF" },
];

const FPS_OPTIONS: readonly number[] = [12, 24, 30];

export function MotionWebtoonExportPanel(props: MotionWebtoonExportPanelProps): JSX.Element {
  const { episode } = props;
  const t = useBilingual("motion-webtoon");
  const [format, setFormat] = useState<MotionExportFormat>("mp4");
  const [fps, setFps] = useState(24);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" });
  const urlRef = useRef<string | null>(null);
  const wavUrlRef = useRef<string | null>(null);

  const revokeUrls = (): void => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    if (wavUrlRef.current) {
      URL.revokeObjectURL(wavUrlRef.current);
      wavUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (wavUrlRef.current) URL.revokeObjectURL(wavUrlRef.current);
    };
  }, []);

  const startExport = async (): Promise<void> => {
    revokeUrls();
    setStatus({ kind: "working", ratio: 0 });
    try {
      const outcome = await exportMotionEpisode(episode, {
        format,
        fps,
        includeAudio,
        onProgress: (ratio) => setStatus({ kind: "working", ratio }),
      });
      const url = URL.createObjectURL(outcome.blob);
      urlRef.current = url;
      const wavUrl = outcome.wavBlob ? URL.createObjectURL(outcome.wavBlob) : null;
      wavUrlRef.current = wavUrl;
      setStatus({
        kind: "done",
        url,
        fileName: outcome.fileName,
        plan: outcome.plan,
        audioMuxed: outcome.audioMuxed,
        wavUrl,
        wavFileName: outcome.wavFileName,
      });
    } catch (error) {
      setStatus({
        kind: "error",
        message: error instanceof MotionExportImageError
          ? formatI18nTemplate(t(
              "컷 {v0}의 이미지를 불러오지 못했어요. 이 컷의 이미지를 다시 골라 주세요.",
              "We couldn't load the image for cut {v0}. Choose its image again.",
            ), { v0: String(error.cutNumber) })
          : error instanceof Error ? error.message : t(L.exportFailed.titleKo, L.exportFailed.titleEn),
      });
    }
  };

  const working = status.kind === "working";
  const noCuts = episode.cuts.length === 0;

  return (
    <section className="mw-panel [word-break:keep-all]" aria-label={t(L.exportTitle.titleKo, L.exportTitle.titleEn)}>
      <div className="mw-panel-head">
        <h2>{t(L.exportTitle.titleKo, L.exportTitle.titleEn)}</h2>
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
          disabled={working || noCuts}
          onClick={() => void startExport()}
        >
          {working ? t(L.exportWorking.titleKo, L.exportWorking.titleEn) : t(L.exportStart.titleKo, L.exportStart.titleEn)}
        </button>
      </div>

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
              "오디오 트랙 포함 켜짐 (MP4·WebM 멀티플렉싱 + .wav 마스터)",
              "Audio track muxing ON (MP4/WebM + .wav master)",
            )
          : t("오디오 트랙 제외 (무음 영상만 내보내기)", "Audio track OFF (silent video only)")}
      </button>

      {noCuts && <p className="mw-export-status">{t(L.exportNoCuts.titleKo, L.exportNoCuts.titleEn)}</p>}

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
          <p className="mw-export-status">
            {t(L.exportDone.titleKo, L.exportDone.titleEn)}{" "}
            {t(status.plan.reasonKo, status.plan.reasonEn)}
            {status.audioMuxed
              ? t(" · 오디오 트랙 멀티플렉싱 완료", " · Audio track multiplexed")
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
              {t("오디오 마스터(.wav) 내려받기", "Download audio master (.wav)")} — {status.wavFileName}
            </a>
          )}
        </div>
      )}

      {status.kind === "error" && (
        <p className="mw-export-error" role="alert">
          {status.message}
        </p>
      )}
    </section>
  );
}
