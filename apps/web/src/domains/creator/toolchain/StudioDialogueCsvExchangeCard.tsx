import {
  AlertTriangle,
  Copy,
  Download,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { useMemo, useState, type ChangeEvent, type ReactElement } from "react";

import {
  SAMPLE_DIALOGUE_EXCHANGE_ROWS,
  auditLocalizationMetrics,
  diffDialogueExchangeRows,
  exportDialogueToCsv,
  exportDialogueToJson,
  parseDialogueFromCsv,
  parseDialogueFromJson,
  type DialogueExchangeRow,
} from "./studio-dialogue-csv-exchange";

export interface StudioDialogueCsvExchangeCardProps {
  readonly onNotify: (messageKo: string) => void;
  readonly onCopyText: (text: string, label: string) => Promise<void>;
}

const BTN_PRIMARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:hover:opacity-90 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const BTN_SECONDARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/50 hover:text-fg motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function triggerFileDownload(content: string, fileName: string, mimeType: string): void {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
  try {
    const blob = new Blob([content], { type: mimeType });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(href);
  } catch {
    // 다운로드가 제한된 테스트·샌드박스 환경에서는 상태 안내만 표시한다.
  }
}

export function StudioDialogueCsvExchangeCard({
  onNotify,
  onCopyText,
}: StudioDialogueCsvExchangeCardProps): ReactElement {
  const [dialogueRows, setDialogueRows] = useState<readonly DialogueExchangeRow[]>(
    SAMPLE_DIALOGUE_EXCHANGE_ROWS,
  );
  const [importText, setImportText] = useState("");

  const localizationAudit = useMemo(
    () => auditLocalizationMetrics(dialogueRows),
    [dialogueRows],
  );

  const importPreview = useMemo(() => {
    const trimmed = importText.trim();
    if (!trimmed) return null;
    const parsed = trimmed.startsWith("{") || trimmed.startsWith("[")
      ? parseDialogueFromJson(trimmed)
      : parseDialogueFromCsv(trimmed);
    if (!parsed.ok) {
      return { parsed, diff: null, mergedAudit: null };
    }
    const diff = diffDialogueExchangeRows(dialogueRows, parsed.rows);
    const mergedAudit = auditLocalizationMetrics(diff.mergedRows);
    return { parsed, diff, mergedAudit };
  }, [dialogueRows, importText]);

  const handleDownloadCsv = () => {
    const csv = exportDialogueToCsv(dialogueRows, { includeBom: true, lineEnding: "\r\n" });
    triggerFileDownload(csv, "episode-dialogue-utf8bom.csv", "text/csv;charset=utf-8");
    onNotify("UTF-8 BOM CSV 대사표를 내려받았어요(Excel·Google Sheets 한글 호환).");
  };

  const handleDownloadJson = () => {
    const json = exportDialogueToJson(dialogueRows, {
      seriesTitle: "게이트 브레이커",
      episodeLabel: "49화",
    });
    triggerFileDownload(json, "episode-dialogue.json", "application/json;charset=utf-8");
    onNotify("JSON 대사표 패키지를 내려받았어요.");
  };

  const handleUploadDialogueFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      onNotify(`${file.name} 파일을 불러와 말풍선 Diff를 계산했어요.`);
    } catch {
      onNotify("대사표 파일을 읽지 못했어요. UTF-8 CSV/JSON인지 확인해 주세요.");
    }
    event.target.value = "";
  };

  const handleApplyDialogueDiff = () => {
    if (!importPreview?.diff) return;
    setDialogueRows(importPreview.diff.mergedRows);
    onNotify(
      `말풍선 Diff를 반영했어요(추가 ${importPreview.diff.addedCount} · 수정 ${importPreview.diff.updatedCount} · 유지 ${importPreview.diff.unchangedCount}).`,
    );
    setImportText("");
  };

  const handleUpdateRowField = (
    cutId: string,
    balloonId: string,
    field: "targetEn" | "targetJa",
    value: string,
  ) => {
    setDialogueRows((prev) =>
      prev.map((row) =>
        row.cutId === cutId && row.balloonId === balloonId ? { ...row, [field]: value } : row,
      ),
    );
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
          <h3 className="text-sm font-semibold text-fg [text-wrap:balance]">
            대사표 CSV/JSON 양방향 일괄 교환 (식자·번역팀)
          </h3>
        </div>
        <div
          data-testid="dialogue-qa-summary-bar"
          className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums"
        >
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-fg-2">
            말풍선 {localizationAudit.totalBalloons}개
          </span>
          <span className="rounded-md border border-warn/45 bg-warn/10 px-2 py-0.5 font-semibold text-warn">
            1.45× 초과 {localizationAudit.lengthExpansionCount}건
          </span>
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-fg-2">
            누락 번역 {localizationAudit.totalMissingTranslations}칸
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="dialogue-download-csv-btn"
          onClick={handleDownloadCsv}
          style={{ minHeight: "44px", minWidth: "44px" }}
          className={BTN_PRIMARY}
        >
          <Download className="size-3.5" aria-hidden="true" />
          UTF-8 BOM CSV 내려받기
        </button>
        <button
          type="button"
          data-testid="dialogue-download-json-btn"
          onClick={handleDownloadJson}
          style={{ minHeight: "44px", minWidth: "44px" }}
          className={BTN_SECONDARY}
        >
          <Download className="size-3.5" aria-hidden="true" />
          JSON 내려받기
        </button>
        <button
          type="button"
          onClick={() =>
            void onCopyText(
              exportDialogueToCsv(dialogueRows, { includeBom: false, lineEnding: "\n" }),
              "대사표 CSV",
            )
          }
          style={{ minHeight: "44px", minWidth: "44px" }}
          className={BTN_SECONDARY}
        >
          <Copy className="size-3.5" aria-hidden="true" />
          CSV 복사
        </button>
        <label style={{ minHeight: "44px", minWidth: "44px" }} className={BTN_SECONDARY}>
          <Upload className="size-3.5" aria-hidden="true" />
          <span>수정본 CSV/JSON 파일 열기</span>
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(e) => void handleUploadDialogueFile(e)}
            className="sr-only"
          />
        </label>
      </div>

      {/* 현재 에피소드 대사표 미리보기·인라인 수정 */}
      <div className="overflow-x-auto overscroll-contain rounded-xl border border-line bg-panel/50">
        <table className="w-full min-w-[680px] border-collapse text-left text-[11px]">
          <thead className="border-b border-line bg-panel text-fg-2">
            <tr>
              <th className="px-2.5 py-2 font-semibold">컷 / 말풍선</th>
              <th className="px-2.5 py-2 font-semibold">화자 · 한국어 원문</th>
              <th className="px-2.5 py-2 font-semibold">영어(EN) 편집</th>
              <th className="px-2.5 py-2 font-semibold">일본어(JA · 세로)</th>
              <th className="px-2.5 py-2 font-semibold">상태</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {dialogueRows.map((row) => (
              <tr key={`${row.cutId}-${row.balloonId}`} className="align-top">
                <td className="whitespace-nowrap px-2.5 py-2 font-mono tabular-nums text-fg-2">
                  <div>{row.cutId}</div>
                  <div className="text-[10px] text-fg-3">{row.balloonId}</div>
                </td>
                <td className="px-2.5 py-2">
                  <div className="font-semibold text-fg">{row.speaker || "화자 미지정"}</div>
                  <div className="mt-0.5 whitespace-pre-line text-fg-2">{row.sourceKo}</div>
                </td>
                <td className="px-2.5 py-2">
                  <input
                    type="text"
                    aria-label={`${row.cutId} ${row.balloonId} 영어 번역`}
                    value={row.targetEn}
                    onChange={(e) =>
                      handleUpdateRowField(row.cutId, row.balloonId, "targetEn", e.target.value)
                    }
                    className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-fg sm:min-h-9"
                  />
                </td>
                <td className="px-2.5 py-2">
                  <input
                    type="text"
                    aria-label={`${row.cutId} ${row.balloonId} 일본어 번역`}
                    value={row.targetJa}
                    onChange={(e) =>
                      handleUpdateRowField(row.cutId, row.balloonId, "targetJa", e.target.value)
                    }
                    className="min-h-11 w-full rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-fg sm:min-h-9"
                  />
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 text-[10px] font-semibold text-fg-2">
                  {row.status}
                  {row.verticalJa ? <span className="ml-1 text-accent">세로JA</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 번역 QA 경고 목록 */}
      {localizationAudit.warnings.length > 0 ? (
        <ul
          data-testid="dialogue-qa-warning-list"
          className="space-y-1.5 rounded-xl border border-warn/35 bg-warn/10 p-3 text-[11px]"
        >
          {localizationAudit.warnings.map((warning, idx) => (
            <li
              key={`${warning.kind}-${warning.balloonId}-${warning.locale}-${idx}`}
              className="flex gap-2 text-fg"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden="true" />
              <span>{warning.messageKo}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* 수정본 CSV/JSON 붙여넣기 & Diff 미리보기·일괄 적용 */}
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel/60 p-3">
        <label className="flex flex-col gap-1 text-[11px] font-medium text-fg-2">
          번역·식자팀 수정본 CSV 또는 JSON 붙여넣기 (말풍선 단위 Diff 자동 비교)
          <textarea
            data-testid="dialogue-import-textarea"
            rows={3}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="cutId,balloonId,speaker,sourceKo,targetEn,targetJa,targetId,targetVi,targetTh,sfxNote,verticalJa,status"
            className="w-full rounded-lg border border-line bg-card p-2 font-mono text-[11px] text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </label>

        {importPreview ? (
          importPreview.parsed.ok && importPreview.diff ? (
            <div
              data-testid="dialogue-diff-preview"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-card p-2.5 text-[11px]"
            >
              <div className="flex flex-wrap items-center gap-2 tabular-nums text-fg">
                <span className="font-semibold text-good">추가 {importPreview.diff.addedCount}</span>
                <span className="font-semibold text-accent">수정 {importPreview.diff.updatedCount}</span>
                <span className="text-fg-2">유지 {importPreview.diff.unchangedCount}</span>
                <span className="text-fg-3">미포함(보존) {importPreview.diff.removedCount}</span>
                {importPreview.mergedAudit ? (
                  <span className="text-warn">
                    반영 후 팽창 경고 {importPreview.mergedAudit.lengthExpansionCount}건
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                data-testid="dialogue-apply-diff-btn"
                onClick={handleApplyDialogueDiff}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className={BTN_PRIMARY}
              >
                변경분 일괄 반영
              </button>
            </div>
          ) : (
            <div
              data-testid="dialogue-import-errors"
              className="rounded-lg border border-bad/45 bg-bad/10 p-2.5 text-[11px] text-bad"
            >
              {importPreview.parsed.errors.join(" / ")}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
