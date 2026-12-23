/**
 * 모션 웹툰 프로덕션 큐시트 CSV 양방향 불러오기(.csv 파일 업로드 · 텍스트 붙여넣기 · 1클릭 되돌리기) 바.
 */

import { FileUp, RotateCcw } from "lucide-react";
import type { ChangeEvent, JSX } from "react";
import { useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";
import type {
  MotionScrollRigId,
  MotionSyncPacingId,
} from "./motion-webtoon-cuesheet-csv";
import { applyCueSheetCsvToEpisode } from "./motion-webtoon-cuesheet-import";
import type { MotionEpisode } from "./motion-webtoon-model";
import { readWrittenText } from "../text-import/read-written-text";

export interface CueSheetAppliedPayload {
  readonly episode: MotionEpisode;
  readonly importedAspectRatio: MotionAspectRatioId | null;
  readonly importedScrollRig: MotionScrollRigId | null;
  readonly importedSyncPacing: MotionSyncPacingId | null;
}

export interface MotionWebtoonCueSheetImportBarProps {
  readonly episode: MotionEpisode;
  readonly aspectRatio: MotionAspectRatioId;
  readonly onApplyImport: (payload: CueSheetAppliedPayload) => void;
}

interface UndoSnapshot {
  readonly episode: MotionEpisode;
  readonly aspectRatio: MotionAspectRatioId;
}

export function MotionWebtoonCueSheetImportBar(
  props: MotionWebtoonCueSheetImportBarProps,
): JSX.Element {
  const { episode, aspectRatio, onApplyImport } = props;
  const t = useBilingual("motion-webtoon");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [statusMessage, setStatusMessage] = useState<{
    readonly kind: "ok" | "error";
    readonly ko: string;
    readonly en: string;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);

  const runCsvImport = (rawCsv: string) => {
    const result = applyCueSheetCsvToEpisode(episode, rawCsv);
    if (!result.ok) {
      setStatusMessage({
        kind: "error",
        ko: result.messageKo,
        en: result.messageEn,
      });
      return;
    }

    setUndoSnapshot({ episode, aspectRatio });
    setPasteText("");
    onApplyImport({
      episode: result.episode,
      importedAspectRatio: result.importedAspectRatio,
      importedScrollRig: result.importedScrollRig,
      importedSyncPacing: result.importedSyncPacing,
    });

    const aspectNoteKo = result.importedAspectRatio ? ` · 화면비 ${result.importedAspectRatio}` : "";
    const aspectNoteEn = result.importedAspectRatio ? ` · aspect ${result.importedAspectRatio}` : "";
    setStatusMessage({
      kind: "ok",
      ko: `큐시트 CSV에서 ${result.updatedCutCount}개 컷 연출·포커스·오디오를 반영했어요${aspectNoteKo}.`,
      en: `Updated ${result.updatedCutCount} cuts from cue-sheet CSV${aspectNoteEn}.`,
    });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await readWrittenText(file);
      runCsvImport(text);
    } catch {
      setStatusMessage({
        kind: "error",
        ko: "CSV 파일을 읽지 못했어요. 표를 CSV로 저장한 파일인지 확인해 주세요.",
        en: "Couldn't read the CSV file. Check that the sheet was saved as CSV.",
      });
    }
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    onApplyImport({
      episode: undoSnapshot.episode,
      importedAspectRatio: undoSnapshot.aspectRatio,
      importedScrollRig: null,
      importedSyncPacing: null,
    });
    setUndoSnapshot(null);
    setStatusMessage({
      kind: "ok",
      ko: "큐시트 CSV 반영 이전 상태로 되돌렸어요.",
      en: "Restored episode state before cue-sheet CSV import.",
    });
  };

  const disabled = episode.cuts.length === 0;

  return (
    <div
      data-testid="mw-cuesheet-import-bar"
      className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-2.5 [word-break:keep-all]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        data-testid="mw-cuesheet-import-file-input"
        aria-label={t("큐시트 CSV 파일 가져오기", "Import cue-sheet CSV file")}
        onChange={(e) => void handleFileChange(e)}
        className="sr-only"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="mw-cuesheet-import-file-btn"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
          className="mw-btn min-h-11! inline-flex flex-1 items-center justify-center gap-1.5 text-xs font-semibold text-fg-2"
        >
          <FileUp size={14} aria-hidden="true" />
          <span>
            {t(
              "수정된 큐시트(.csv) 불러와 컷 연출 업데이트",
              "Import edited cue-sheet (.csv) to update cuts",
            )}
          </span>
        </button>

        {undoSnapshot && (
          <button
            type="button"
            data-testid="mw-cuesheet-import-undo-btn"
            onClick={handleUndo}
            className="mw-btn min-h-11! inline-flex items-center justify-center gap-1 px-3 text-xs font-semibold text-accent border-accent"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{t("되돌리기", "Undo")}</span>
          </button>
        )}
      </div>

      <details data-testid="mw-cuesheet-paste-disclosure" className="text-xs">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-fg-3">
          {t("스프레드시트·CSV 텍스트 직접 붙여넣기", "Paste cue-sheet CSV text directly")}
        </summary>
        <div className="mt-1.5 flex flex-col gap-1.5">
          <textarea
            data-testid="mw-cuesheet-paste-textarea"
            rows={3}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="cutOrder,cutId,cameraMove,durationSeconds,..."
            aria-label={t("큐시트 CSV 본문", "Cue-sheet CSV content")}
            className="w-full rounded-md border border-line bg-card p-2 font-mono text-xs text-fg"
          />
          <button
            type="button"
            data-testid="mw-cuesheet-paste-apply-btn"
            disabled={disabled || !pasteText.trim()}
            onClick={() => runCsvImport(pasteText)}
            className="mw-btn mw-btn-primary min-h-11! w-full text-xs font-semibold"
          >
            {t("붙여넣은 큐시트 CSV 반영", "Apply pasted cue-sheet CSV")}
          </button>
        </div>
      </details>

      {statusMessage && (
        <p
          data-testid="mw-cuesheet-import-status"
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
