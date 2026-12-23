/**
 * 모션 웹툰 자막 사이드카(`.srt` · `.vtt`) 양방향 불러오기 · 붙여넣기 · 1클릭 되돌리기 바.
 */

import { FileUp, RotateCcw } from "lucide-react";
import type { ChangeEvent, JSX } from "react";
import { useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { applyCaptionSidecarToEpisode } from "./motion-webtoon-caption-import";
import type { CaptionStyle } from "./motion-webtoon-captions";
import type { MotionEpisode } from "./motion-webtoon-model";
import { readWrittenText } from "../text-import/read-written-text";

export interface CaptionSidecarAppliedPayload {
  readonly episode: MotionEpisode;
  readonly style: CaptionStyle;
}

export interface MotionWebtoonCaptionImportBarProps {
  readonly episode: MotionEpisode;
  readonly style: CaptionStyle;
  readonly onApplyImport: (payload: CaptionSidecarAppliedPayload) => void;
}

interface CaptionUndoSnapshot {
  readonly episode: MotionEpisode;
  readonly style: CaptionStyle;
}

export function MotionWebtoonCaptionImportBar(
  props: MotionWebtoonCaptionImportBarProps,
): JSX.Element {
  const { episode, style, onApplyImport } = props;
  const t = useBilingual("motion-webtoon");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [statusMessage, setStatusMessage] = useState<{
    readonly kind: "ok" | "error";
    readonly ko: string;
    readonly en: string;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<CaptionUndoSnapshot | null>(null);

  const runSidecarImport = (rawText: string) => {
    const result = applyCaptionSidecarToEpisode(episode, rawText);
    if (!result.ok) {
      setStatusMessage({
        kind: "error",
        ko: result.messageKo,
        en: result.messageEn,
      });
      return;
    }

    setUndoSnapshot({ episode, style });
    setPasteText("");

    const nextStyle: CaptionStyle = result.importedPosition
      ? { ...style, position: result.importedPosition }
      : style;

    onApplyImport({
      episode: result.episode,
      style: nextStyle,
    });

    const formatBadge = result.detectedFormat.toUpperCase();
    const notesKo: string[] = [];
    const notesEn: string[] = [];
    if (result.addedCharacterCount > 0) {
      notesKo.push(`신규 화자 ${result.addedCharacterCount}명 등록`);
      notesEn.push(`${result.addedCharacterCount} new speaker(s)`);
    }
    if (result.importedPosition) {
      notesKo.push(`자막 위치 ${result.importedPosition === "top" ? "위쪽" : "아래쪽"}`);
      notesEn.push(`position ${result.importedPosition}`);
    }
    if (result.skippedCueCount > 0) {
      notesKo.push(`범위 밖 ${result.skippedCueCount}개 제외`);
      notesEn.push(`${result.skippedCueCount} out-of-range skipped`);
    }

    const suffixKo = notesKo.length > 0 ? ` (${notesKo.join(" · ")})` : "";
    const suffixEn = notesEn.length > 0 ? ` (${notesEn.join(" · ")})` : "";

    setStatusMessage({
      kind: "ok",
      ko: `${formatBadge} 자막 큐 ${result.appliedCueCount}개를 ${result.updatedCutCount}개 컷 대사에 반영했어요${suffixKo}.`,
      en: `Synced ${result.appliedCueCount} ${formatBadge} cues across ${result.updatedCutCount} cuts${suffixEn}.`,
    });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await readWrittenText(file);
      runSidecarImport(text);
    } catch {
      setStatusMessage({
        kind: "error",
        ko: "자막 파일을 읽지 못했어요. SRT 또는 WebVTT 파일인지 확인해 주세요.",
        en: "Couldn't read the subtitle file. Check that it is SRT or WebVTT.",
      });
    }
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    onApplyImport({
      episode: undoSnapshot.episode,
      style: undoSnapshot.style,
    });
    setUndoSnapshot(null);
    setStatusMessage({
      kind: "ok",
      ko: "자막 파일 반영 이전 대사·스타일로 되돌렸어요.",
      en: "Restored dialogues and caption style before subtitle import.",
    });
  };

  const disabled = episode.cuts.length === 0;

  return (
    <div
      data-testid="mw-caption-import-bar"
      className="mt-3 flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 [word-break:keep-all]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip,text/plain"
        data-testid="mw-caption-import-file-input"
        aria-label={t("자막 SRT 또는 VTT 파일 가져오기", "Import SRT or VTT subtitle file")}
        onChange={(e) => void handleFileChange(e)}
        className="sr-only"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="mw-caption-import-file-btn"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="mw-btn min-h-11! inline-flex flex-1 items-center justify-center gap-1.5 text-xs font-semibold text-fg-2"
        >
          <FileUp size={14} aria-hidden="true" />
          <span>
            {t(
              "번역·수정된 자막(.srt/.vtt) 불러와 대사 동기화",
              "Import edited subtitles (.srt/.vtt) to sync dialogue",
            )}
          </span>
        </button>

        {undoSnapshot && (
          <button
            type="button"
            data-testid="mw-caption-import-undo-btn"
            onClick={handleUndo}
            className="mw-btn min-h-11! inline-flex items-center justify-center gap-1 px-3 text-xs font-semibold text-accent border-accent"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{t("되돌리기", "Undo")}</span>
          </button>
        )}
      </div>

      <details data-testid="mw-caption-paste-disclosure" className="text-xs">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-fg-3">
          {t(
            "SRT · WebVTT 자막 텍스트 직접 붙여넣기",
            "Paste SRT or WebVTT subtitle text directly",
          )}
        </summary>
        <div className="mt-1.5 flex flex-col gap-1.5">
          <textarea
            data-testid="mw-caption-paste-textarea"
            rows={3}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={t(
              "WEBVTT\n\n00:00:01.000 --> 00:00:04.500\n<v 주인공>번역·수정한 대사</v>",
              "WEBVTT\n\n00:00:01.000 --> 00:00:04.500\n<v Hero>Translated or edited line</v>",
            )}
            aria-label={t("자막 파일 본문", "Subtitle file content")}
            className="w-full rounded-md border border-line bg-card p-2 font-mono text-xs text-fg"
          />
          <button
            type="button"
            data-testid="mw-caption-paste-apply-btn"
            disabled={disabled || !pasteText.trim()}
            onClick={() => runSidecarImport(pasteText)}
            className="mw-btn mw-btn-primary min-h-11! w-full text-xs font-semibold"
          >
            {t("붙여넣은 자막 반영", "Apply pasted subtitles")}
          </button>
        </div>
      </details>

      {statusMessage && (
        <p
          data-testid="mw-caption-import-status"
          role={statusMessage.kind === "error" ? "alert" : "status"}
          className={`m-0 text-xs font-semibold ${
            statusMessage.kind === "error" ? "text-warn" : "text-accent"
          }`}
        >
          {t(statusMessage.ko, statusMessage.en)}
        </p>
      )}
    </div>
  );
}
