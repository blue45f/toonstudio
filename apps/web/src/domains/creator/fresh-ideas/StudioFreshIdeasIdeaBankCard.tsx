import { useMemo, useState } from "react";
import { ArrowUpRight, Download, RotateCcw, Trash2 } from "lucide-react";

import {
  deidentifyInternalDraftText,
  type IdeaBankSpreadsheetRow,
} from "./fresh-ideas-quality-ecosystem";
import {
  filterStoredIdeaBankRecords,
  type IdeaBankStatusFilter,
  type StoredIdeaBankRecord,
} from "./fresh-ideas-workspace-export-bridge";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const BANK_STATUS_FILTERS: readonly { readonly id: IdeaBankStatusFilter; readonly labelKo: string }[] = [
  { id: "All", labelKo: "전체" },
  { id: "Seed", labelKo: "Seed" },
  { id: "Drafted", labelKo: "Drafted" },
  { id: "Published", labelKo: "Published" },
];

export function StudioFreshIdeasIdeaBankCard({
  disabled = false,
  savedRecords,
  privacyMaskEnabled = false,
  onExportFilteredBankCsv,
  onChangeRecordStatus,
  onReopenRecordToModeB,
  onRecallBankRecord,
  onDeleteRecord,
}: {
  readonly disabled?: boolean;
  readonly savedRecords: readonly StoredIdeaBankRecord[];
  readonly privacyMaskEnabled?: boolean;
  readonly onExportFilteredBankCsv?: (rows: readonly StoredIdeaBankRecord[]) => void;
  readonly onChangeRecordStatus: (recordId: string, status: IdeaBankSpreadsheetRow["draftStatus"]) => void;
  readonly onReopenRecordToModeB?: (record: StoredIdeaBankRecord) => void;
  readonly onRecallBankRecord?: (record: StoredIdeaBankRecord) => void;
  readonly onDeleteRecord?: (recordId: string) => void;
}) {
  const [bankStatusFilter, setBankStatusFilter] = useState<IdeaBankStatusFilter>("All");
  const [bankSearchQuery, setBankSearchQuery] = useState("");
  const applyMask = (text: string) => (privacyMaskEnabled ? deidentifyInternalDraftText(text) : text);

  const filteredRecords = useMemo(
    () => filterStoredIdeaBankRecords(savedRecords, { statusFilter: bankStatusFilter, query: bankSearchQuery }),
    [savedRecords, bankStatusFilter, bankSearchQuery],
  );

  return (
    <div className="rounded-lg border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-fg">
          로컬 아이디어 뱅크 상태 관리 ({filteredRecords.length}/{savedRecords.length}건)
        </span>
        {savedRecords.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {BANK_STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={disabled}
                data-testid={`fresh-ideas-bank-filter-${f.id}`}
                onClick={() => setBankStatusFilter(f.id)}
                className={`min-h-11 rounded-lg border px-2 py-1 font-mono text-[11px] ${
                  bankStatusFilter === f.id
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {f.labelKo}
              </button>
            ))}
            {onExportFilteredBankCsv && filteredRecords.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-export-filtered-bank-csv-btn"
                onClick={() => onExportFilteredBankCsv(filteredRecords)}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Download size={11} strokeWidth={1.5} aria-hidden />
                <span>필터 CSV 복사</span>
              </button>
            )}
          </div>
        )}
      </div>

      {savedRecords.length > 0 && (
        <input
          type="search"
          disabled={disabled}
          aria-label="아이디어 뱅크 키워드 검색"
          data-testid="fresh-ideas-bank-search-input"
          value={bankSearchQuery}
          placeholder="헤드라인·렌즈·소스 검색"
          onChange={(e) => setBankSearchQuery(e.target.value)}
          className="mt-2 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
        />
      )}

      {filteredRecords.length > 0 ? (
        <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
          {filteredRecords.slice(0, 25).map((rec) => (
            <li
              key={rec.id}
              className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-line bg-panel px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate text-xs text-fg-2">
                <strong className="font-mono text-fg">{rec.lensId}</strong> · {applyMask(rec.headlineKo)}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {onReopenRecordToModeB && (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${rec.lensId} 초안 열기`}
                    data-testid={`fresh-ideas-bank-open-${rec.id}`}
                    onClick={() => onReopenRecordToModeB(rec)}
                    className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                  >
                    <span>초안 열기</span>
                    <ArrowUpRight size={11} strokeWidth={1.5} aria-hidden />
                  </button>
                )}
                {onRecallBankRecord && (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${rec.lensId} 원문으로 불러오기`}
                    data-testid={`fresh-ideas-bank-recall-${rec.id}`}
                    onClick={() => onRecallBankRecord(rec)}
                    className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] text-fg-2 hover:bg-raised ${MOTION_BTN}`}
                  >
                    <RotateCcw size={11} strokeWidth={1.5} aria-hidden />
                    <span>원문 복원</span>
                  </button>
                )}
                <select
                  aria-label={`${rec.lensId} 진행 상태`}
                  data-testid={`fresh-ideas-bank-status-${rec.id}`}
                  value={rec.draftStatus}
                  onChange={(e) =>
                    onChangeRecordStatus(
                      rec.id,
                      e.target.value as IdeaBankSpreadsheetRow["draftStatus"],
                    )
                  }
                  className="min-h-11 rounded-lg border border-line bg-card px-2 font-mono text-[11px] text-fg"
                >
                  <option value="Seed">Seed</option>
                  <option value="Drafted">Drafted</option>
                  <option value="Published">Published</option>
                </select>
                {onDeleteRecord && (
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${rec.lensId} 시드 삭제`}
                    data-testid={`fresh-ideas-bank-delete-${rec.id}`}
                    onClick={() => onDeleteRecord(rec.id)}
                    className={`inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2 text-fg-3 hover:border-bad/50 hover:text-bad ${MOTION_BTN}`}
                  >
                    <Trash2 size={12} strokeWidth={1.5} aria-hidden />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-fg-3">
          {savedRecords.length === 0
            ? "상단 [아이디어 뱅크 5행 저장] 버튼을 누르면 7열 메타데이터 시드가 브라우저에 보관돼요."
            : "선택한 필터·검색어와 일치하는 아이디어 시드가 없어요."}
        </p>
      )}
    </div>
  );
}
