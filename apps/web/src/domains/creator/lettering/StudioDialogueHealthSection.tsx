import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { DialogueHealthReport } from "./studio-dialogue-health";

export function StudioDialogueHealthSection({
  report,
  onSelectElement,
}: {
  readonly report: DialogueHealthReport;
  readonly onSelectElement: (pageId: string, elementId: string) => void;
}) {
  const t = useBilingual("StudioDialogueHealthSection");
  if (report.totalItems === 0) {
    return (
      <p className="px-1 py-2 text-xs leading-6 text-fg-3 [word-break:keep-all]">
        {t("아직 대사가 없어요. 말풍선을 넣으면 페이지별 대사량과 보이지 않는 문자를 살펴봐요.", "No dialogue yet. Add balloons and this checks per-page volume and invisible characters.")}
      </p>
    );
  }
  return (
    <div className="space-y-2 [word-break:keep-all]">
      <p className="px-1 text-xs leading-6 text-fg-2">
        {t(
          `대사 ${report.totalItems}개, 공백 빼고 ${report.totalChars.toLocaleString()}자예요. 페이지 예산은 ${report.pageCharBudget.toLocaleString()}자로 잡았어요. 넘었다고 막지는 않아요.`,
          `${report.totalItems} lines, ${report.totalChars.toLocaleString()} characters without spaces. Page budget is ${report.pageCharBudget.toLocaleString()} characters; going over does not block you.`,
        )}
      </p>
      <ul className="space-y-1.5" aria-label={t("페이지별 대사량", "Dialogue volume by page")}>
        {report.pages.map((page) => {
          const percent = Math.min(100, Math.round(page.budgetRatio * 100));
          return (
            <li key={page.pageId} className="px-1">
              <div className="flex items-center justify-between gap-2 text-xs text-fg-3">
                <span>{t(`${page.pageIndex + 1}페이지 · 대사 ${page.itemCount}개`, `Page ${page.pageIndex + 1} · ${page.itemCount} lines`)}</span>
                <span className="tabular-nums">
                  {t(`${page.charCount.toLocaleString()}자 · 예산 ${Math.round(page.budgetRatio * 100)}%`, `${page.charCount.toLocaleString()} chars · ${Math.round(page.budgetRatio * 100)}% of budget`)}
                </span>
              </div>
              <div
                role="meter"
                aria-label={t(`${page.pageIndex + 1}페이지 대사량 예산 사용률`, `Page ${page.pageIndex + 1} dialogue budget usage`)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised"
              >
                <div
                  className={page.budgetRatio > 1 ? "h-full bg-bad" : "h-full bg-accent"}
                  style={{ width: `${percent}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {report.issues.length === 0 ? (
        <p className="px-1 text-xs leading-6 text-fg-3">
          {t("대사량·길이·보이지 않는 문자·띄어쓰기·대비 점검에서 문제를 찾지 못했어요.", "No issues found in volume, length, invisible characters, spacing, or contrast.")}
        </p>
      ) : (
        <ul className="space-y-1" aria-label={t("대사 점검 결과", "Dialogue check results")}>
          {report.issues.slice(0, 30).map((issue, index) => (
            <li key={`${issue.kind}-${issue.itemId ?? "page"}-${index}`}>
              {issue.itemId ? (
                <button
                  type="button"
                  className="min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-xs leading-5 text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  onClick={() => {
                    const page = report.pages.find(
                      (candidate) => candidate.pageIndex === issue.pageIndex,
                    );
                    if (page && issue.itemId) onSelectElement(page.pageId, issue.itemId);
                  }}
                >
                  {t(issue.messageKo, issue.messageEn)}
                </button>
              ) : (
                <p className="px-2 py-1.5 text-xs leading-5 text-fg-2">{t(issue.messageKo, issue.messageEn)}</p>
              )}
            </li>
          ))}
          {report.issues.length > 30 ? (
            <li className="px-2 py-1.5 text-xs leading-5 text-fg-3">
              {t(`외 ${report.issues.length - 30}건이 더 있어요. 위 항목부터 고치면 목록이 줄어요.`, `${report.issues.length - 30} more. Fixing from the top shrinks the list.`)}
            </li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
