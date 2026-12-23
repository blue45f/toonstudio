import { CheckCircle2, Download, ExternalLink, MapPin, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { buttonClass } from "@/shared/components/ui/button-utils";
import type { useT } from "@/shared/lib/i18n";
import type { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { isImageUrl, isWebUrl } from "./external-review-frames";
import type { ProductionExternalReviewView } from "./production-api";
import type { ExternalReviewDecisionFilter } from "./production-external-review-csv";
import { parsePinCoordinateFromNote } from "./production-external-review-pin";

type T = ReturnType<typeof useT>;
type Bt = ReturnType<typeof useBilingual>;
type Decision = "comment" | "approve" | "request-changes";

function decisionTone(decision: Decision): string {
  if (decision === "approve") return "text-good";
  if (decision === "request-changes") return "text-bad";
  return "text-accent";
}

/** 지금 보고 있는 제출본의 버전·형식·기준·첨부. */
export function ExternalReviewSubmissionDetails({ submission, number, t, bt, formatDate }: {
  readonly submission: ProductionExternalReviewView["submissions"][number];
  readonly number: number;
  readonly t: T;
  readonly bt: Bt;
  readonly formatDate: (value: string) => string;
}) {
  const criteria = submission.deliverable?.completionCriteria ?? [];
  const otherRefs = submission.evidenceRefs.filter((reference) => !isImageUrl(reference));
  const rows: ReadonlyArray<readonly [string, string]> = [
    [bt("버전", "Revision"), `${submission.revisionRef.lineage} r${submission.revisionRef.revision}`],
    [t("extreview.submission.format"), submission.deliverable?.expectedFormat ?? t("extreview.submission.noFormat")],
    [t("extreview.submission.submittedAt"), formatDate(submission.submittedAt)],
  ];
  return (
    <div className="space-y-4 text-sm">
      <p className="font-semibold">{t("extreview.submission.n", { n: number })}</p>
      <dl className="divide-y divide-line">
        {rows.map(([term, value]) => (
          <div key={term} className="flex justify-between gap-4 py-2"><dt className="text-fg-2">{term}</dt><dd className="text-right font-semibold">{value}</dd></div>
        ))}
        <div className="flex justify-between gap-4 py-2">
          <dt className="text-fg-2">{t("extreview.submission.digest")}</dt>
          <dd className="break-all text-right font-mono" title={submission.revisionRef.digest}>{submission.revisionRef.digest.slice(0, 24)}…</dd>
        </div>
      </dl>
      {criteria.length > 0 ? (
        <div>
          <h3 className="font-semibold">{t("extreview.submission.criteria")}</h3>
          <ul className="mt-2 space-y-1.5">
            {criteria.map((criterion, index) => (
              <li key={`${criterion}-${index}`} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" /><span>{criterion}</span></li>
            ))}
          </ul>
        </div>
      ) : null}
      {otherRefs.length > 0 ? (
        <div>
          <h3 className="font-semibold">{t("extreview.submission.evidence")}</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {otherRefs.map((reference, index) => isWebUrl(reference) ? (
              <a key={`${reference}-${index}`} href={reference} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                {t("extreview.evidence.open")} <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : <span key={`${reference}-${index}`} className="break-all font-mono text-xs text-fg-2">{reference}</span>)}
          </div>
        </div>
      ) : null}
      {submission.evidenceRefs.some(isImageUrl) ? <p className="text-fg-2">{t("extreview.evidence.previewNote")}</p> : null}
    </div>
  );
}

/** 권한이 없어 감춘 원본이 있다는 안내. 감춘 사실은 늘 화면에 보인다. */
export function ExternalReviewProtectedNote({ count, t }: { readonly count: number; readonly t: T }) {
  if (count <= 0) return null;
  return (
    <p className="mt-3 flex items-start gap-2 text-sm text-fg-2">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />{t("extreview.protected", { n: count })}
    </p>
  );
}

export function ExternalReviewResponsesSection({
  view,
  visibleResponses,
  decisionFilter,
  responseQuery,
  responseTags,
  t,
  bt,
  formatDate,
  decisionLabel,
  onSelectDecisionFilter,
  onChangeResponseQuery,
  onExportCsv,
}: {
  readonly view: ProductionExternalReviewView;
  readonly visibleResponses: ProductionExternalReviewView["review"]["responses"];
  readonly decisionFilter: ExternalReviewDecisionFilter;
  readonly responseQuery: string;
  readonly responseTags: readonly string[];
  readonly t: T;
  readonly bt: Bt;
  readonly formatDate: (value: string) => string;
  readonly decisionLabel: (t: T, decision: Decision) => string;
  readonly onSelectDecisionFilter: (next: ExternalReviewDecisionFilter) => void;
  readonly onChangeResponseQuery: (next: string) => void;
  readonly onExportCsv: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const filters: readonly { readonly id: ExternalReviewDecisionFilter; readonly label: string }[] = [
    { id: "all", label: bt("전체 의견", "All responses") },
    { id: "approve", label: decisionLabel(t, "approve") },
    { id: "comment", label: decisionLabel(t, "comment") },
    { id: "request-changes", label: decisionLabel(t, "request-changes") },
  ];
  const listed = showAll ? visibleResponses : visibleResponses.slice(0, 5);
  return (
    <section aria-label={t("extreview.responses.title")}>
      {view.review.responses.length > 0 ? (
        <div className="mt-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <MoreMenu label={bt("결정 유형 필터", "Decision filter")} text={filters.find((option) => option.id === decisionFilter)?.label} items={filters.map((option) => ({ id: option.id, label: option.label, active: option.id === decisionFilter, onSelect: () => onSelectDecisionFilter(option.id) }))} />
            {responseTags.length > 0 ? (
              <MoreMenu label={bt("태그로 거르기", "Filter by tag")} text={responseTags.some((tag) => responseQuery === `#${tag}`) ? responseQuery : bt("태그", "Tags")} items={responseTags.map((tag) => ({ id: tag, label: `#${tag}`, active: responseQuery === `#${tag}`, onSelect: () => onChangeResponseQuery(`#${tag}`) }))} />
            ) : null}
            <button type="button" onClick={onExportCsv} className={buttonClass({ variant: "outline", size: "sm", className: "ml-auto min-h-11 gap-1.5" })}>
              <Download className="size-4" aria-hidden="true" />
              {bt("검수 결과·응답 CSV", "Export review CSV")}
            </button>
          </div>
          <label className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-fg-3">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">{t("extreview.search.label")}</span>
            <input
              type="search"
              enterKeyHint="search"
              className="w-full bg-transparent text-sm text-fg outline-none"
              value={responseQuery}
              onChange={(event) => onChangeResponseQuery(event.target.value)}
              placeholder={t("extreview.search.placeholder")}
            />
          </label>
          <p className="mt-2 text-xs text-fg-3 tabular-nums">{t("extreview.search.count", { n: visibleResponses.length })}</p>
        </div>
      ) : null}
      <div className="mt-3 divide-y divide-line">
        {listed.map((response) => {
          const parsedPin = parsePinCoordinateFromNote(response.note);
          const bodyText = parsedPin ? parsedPin.cleanNote : response.note;
          return (
            <article key={response.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{response.reviewerName}</p>
                  {parsedPin ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent tabular-nums">
                      <MapPin className="size-3" aria-hidden="true" />
                      X {parsedPin.xPercent}% · Y {parsedPin.yPercent}%
                    </span>
                  ) : null}
                </div>
                <span className={cn("text-xs font-bold", decisionTone(response.decision))}>
                  {decisionLabel(t, response.decision)}
                </span>
              </div>
              {bodyText ? <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-fg-2">{bodyText}</p> : null}
              <p className="mt-2 text-xs text-fg-3 tabular-nums">{formatDate(response.createdAt)}</p>
            </article>
          );
        })}
        {!showAll && visibleResponses.length > 5 ? (
          <button type="button" className="min-h-11 w-full text-sm font-semibold text-accent" onClick={() => setShowAll(true)}>{bt("더 보기", "Show more")}</button>
        ) : null}
        {view.review.responses.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">
            {t("extreview.responses.empty")}
          </p>
        ) : null}
        {view.review.responses.length > 0 && visibleResponses.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-fg-3">
            {t("extreview.search.noResults")}
          </p>
        ) : null}
      </div>
    </section>
  );
}
