import type {
  ExportPreflightGrade,
  ExportPreflightItem,
  ExportPreflightReport,
} from "./studio-export-preflight-report";

const GRADE_LABEL: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "통과",
  warn: "경고",
  blocked: "차단",
};

const GRADE_DOT: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "bg-good",
  warn: "bg-warn",
  blocked: "bg-bad",
};

const GRADE_TEXT: Readonly<Record<ExportPreflightGrade, string>> = {
  pass: "text-good",
  warn: "text-warn",
  blocked: "text-bad",
};

const AREA_LABEL = {
  spec: "규격",
  phone: "스마트폰",
  provenance: "출처 표시",
} as const;

interface StudioExportPreflightReportCardProps {
  readonly report: ExportPreflightReport;
  /** 고칠 행동을 눌렀을 때. 없으면 행동 문장만 보여 준다. */
  readonly onFix?: (item: ExportPreflightItem) => void;
}

/**
 * 출고 프리플라이트 한눈 카드.
 * 상태 점과 큰 숫자 먼저, 고칠 항목만 목록으로 보여 준다.
 */
export function StudioExportPreflightReportCard({
  report,
  onFix,
}: StudioExportPreflightReportCardProps) {
  const attentionItems = report.items.filter((entry) => entry.grade !== "pass");
  const shownScreens = report.phonePreview.screens.slice(0, 12);

  return (
    <section
      aria-label="출고 프리플라이트"
      data-testid="studio-export-preflight-report"
      className="min-w-0 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
        <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-fg">
          <span
            aria-hidden="true"
            data-testid="studio-export-preflight-dot"
            className={`size-3 shrink-0 rounded-full ${GRADE_DOT[report.grade]}`}
          />
          {report.headlineKo}
        </p>
        <dl className="flex items-end gap-4" aria-label="점검 결과 수">
          {(["blocked", "warn", "pass"] as const).map((grade) => (
            <div key={grade} className="text-center">
              <dd className={`text-3xl font-extrabold leading-none ${GRADE_TEXT[grade]}`}>
                {report.counts[grade]}
              </dd>
              <dt className="mt-1 text-xs font-semibold text-fg-3">{GRADE_LABEL[grade]}</dt>
            </div>
          ))}
        </dl>
        <dl className="flex items-end gap-4" aria-label="출력 규모">
          <div className="text-center">
            <dd className="text-3xl font-extrabold leading-none text-fg">{report.fileCount}</dd>
            <dt className="mt-1 text-xs font-semibold text-fg-3">파일</dt>
          </div>
          <div className="text-center">
            <dd className="text-3xl font-extrabold leading-none text-fg">
              {report.phonePreview.screenCount}
            </dd>
            <dt className="mt-1 text-xs font-semibold text-fg-3">스마트폰 화면</dt>
          </div>
          {report.phonePreview.smallestTextPx !== null ? (
            <div className="text-center">
              <dd className="text-3xl font-extrabold leading-none text-fg">
                {report.phonePreview.smallestTextPx}
                <span className="text-sm font-bold text-fg-3">px</span>
              </dd>
              <dt className="mt-1 text-xs font-semibold text-fg-3">가장 작은 글자</dt>
            </div>
          ) : null}
        </dl>
      </div>

      {shownScreens.length > 1 ? (
        <div
          aria-hidden="true"
          className="mt-3 flex gap-1"
          data-testid="studio-export-preflight-screens"
        >
          {shownScreens.map((screen) => (
            <span
              key={screen.index}
              className="flex h-10 min-w-0 flex-1 items-end justify-center rounded-md border border-line bg-panel pb-1 text-[10px] font-bold text-fg-3"
            >
              {screen.cutIds.length > 0 ? `컷 ${screen.cutIds.length}` : ""}
            </span>
          ))}
          {report.phonePreview.screenCount > shownScreens.length ? (
            <span className="flex h-10 items-center px-1 text-xs font-bold text-fg-3">
              +{report.phonePreview.screenCount - shownScreens.length}
            </span>
          ) : null}
        </div>
      ) : null}

      {attentionItems.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {attentionItems.map((entry) => (
            <li
              key={entry.id}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-panel/50 px-3 py-2"
            >
              <span
                aria-hidden="true"
                className={`size-2.5 shrink-0 rounded-full ${GRADE_DOT[entry.grade]}`}
              />
              <span className="min-w-0 flex-1">
                <strong className="text-xs font-bold text-fg">
                  {AREA_LABEL[entry.area]} · {entry.labelKo}
                  {entry.area === "provenance" && entry.grade !== "pass" ? (
                    <span className="ml-2 rounded-full border border-bad/40 bg-bad/10 px-2 py-0.5 text-[11px] font-bold text-bad">
                      누락
                    </span>
                  ) : null}
                </strong>
                <span className="block break-words text-xs leading-5 text-fg-2">
                  {entry.detailKo}
                </span>
              </span>
              {entry.fixKo ? (
                onFix ? (
                  <button
                    type="button"
                    onClick={() => onFix(entry)}
                    className="min-h-11 shrink-0 rounded-lg border border-accent/45 bg-accent-soft/45 px-3 text-xs font-bold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                  >
                    {entry.fixKo}
                  </button>
                ) : (
                  <span className="shrink-0 text-xs font-bold text-accent">{entry.fixKo}</span>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs font-semibold text-good">
          규격·스마트폰·출처 표시 모두 통과했어요.
        </p>
      )}
    </section>
  );
}
