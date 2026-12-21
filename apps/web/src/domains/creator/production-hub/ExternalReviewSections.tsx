import {
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  MapPin,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { KeyboardEvent, MouseEvent } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { EmptyTeach } from "@/shared/components/library-view-empty";
import { formatI18nTemplate, type useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import type { useT } from "@/shared/lib/i18n";

import { EvidenceImage } from "./ExternalReviewEvidenceImage";
import { ProductionHubDisclosure } from "./ProductionHubDisclosure";
import type { ProductionExternalReviewView } from "./production-api";
import type { ExternalReviewDecisionFilter } from "./production-external-review-csv";
import { parsePinCoordinateFromNote } from "./production-external-review-pin";

type T = ReturnType<typeof useT>;
type Bt = ReturnType<typeof useBilingual>;
type Decision = "comment" | "approve" | "request-changes";

export interface ReviewDraftPin {
  readonly submissionId: string;
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
}

export interface ParsedResponsePin {
  readonly responseId: string;
  readonly number: number;
  readonly imageIndex: number;
  readonly xPercent: number;
  readonly yPercent: number;
  readonly cleanNote: string;
  readonly author: string;
}

function isWebUrl(value: string): boolean {
  return /^https?:\/\//iu.test(value);
}

function isImageUrl(value: string): boolean {
  return isWebUrl(value) && /\.(png|jpe?g|gif|webp|avif|svg)(\?[^#]*)?(#.*)?$/iu.test(value);
}

function decisionTone(decision: Decision): string {
  if (decision === "approve") return "border-good/35 bg-good/10 text-good";
  if (decision === "request-changes") return "border-bad/35 bg-bad/10 text-bad";
  return "border-accent/35 bg-accent-soft text-accent";
}

function submissionStatusTone(status: string): string {
  if (status === "approved") return "border-good/35 bg-good/10 text-good";
  if (status === "rejected" || status === "request-changes" || status === "changes-requested") {
    return "border-bad/35 bg-bad/10 text-bad";
  }
  return "border-line bg-panel text-fg-2";
}

export function ExternalReviewSubmissionsSection({
  view,
  reviewerName,
  mayEditDraft,
  pinPlacementKey,
  selectedPin,
  parsedPins,
  t,
  bt,
  formatDate,
  submissionStatusLabel,
  onTogglePinPlacement,
  onPlacePin,
  onMovePinWithKeyboard,
}: {
  readonly view: ProductionExternalReviewView;
  readonly reviewerName: string;
  readonly mayEditDraft: boolean;
  readonly pinPlacementKey: string | null;
  readonly selectedPin: ReviewDraftPin | null;
  readonly parsedPins: readonly ParsedResponsePin[];
  readonly t: T;
  readonly bt: Bt;
  readonly formatDate: (value: string) => string;
  readonly submissionStatusLabel: (t: T, status: string) => string;
  readonly onTogglePinPlacement: (key: string) => void;
  readonly onPlacePin: (submissionId: string, imageIndex: number, event: MouseEvent<HTMLButtonElement>) => void;
  readonly onMovePinWithKeyboard: (submissionId: string, imageIndex: number, event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <section aria-label={t("extreview.submissions.label")} className="space-y-4">
      {view.submissions.map((submission, index) => {
        const criteria = submission.deliverable?.completionCriteria ?? [];
        const imageRefs = submission.evidenceRefs.filter(isImageUrl);
        const otherRefs = submission.evidenceRefs.filter((reference) => !isImageUrl(reference));
        return (
          <article key={submission.id} className="relative overflow-hidden rounded-3xl border border-line bg-card p-5 sm:p-6">
            {view.review.watermark ? (
              <div
                data-testid="extreview-dynamic-watermark"
                className="pointer-events-none absolute -right-6 top-6 rotate-12 select-none text-right opacity-45"
                aria-hidden="true"
              >
                <div className="text-4xl font-semibold tracking-wider text-fg-3">REVIEW</div>
                <div className="mt-0.5 font-mono text-xs font-semibold uppercase tracking-wide text-fg-3">
                  {(reviewerName.trim() || view.projectTitle)} · {view.review.id.slice(0, 8)}
                </div>
              </div>
            ) : null}
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <FileCheck2 className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold tracking-normal text-fg-3 [word-break:keep-all]">
                      {t("extreview.submission.n", { n: index + 1 })}
                    </p>
                    <h2 className="mt-1 text-base font-semibold">
                      {submission.deliverable?.type ?? t("extreview.submission.noDeliverable")}
                    </h2>
                  </div>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-xs font-bold ${submissionStatusTone(submission.status)}`}>
                  {submissionStatusLabel(t, submission.status)}
                </span>
              </div>

              <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-line bg-panel p-3">
                  <dt className="text-fg-3">Revision</dt>
                  <dd className="mt-1 font-bold tabular-nums">{submission.revisionRef.lineage} r{submission.revisionRef.revision}</dd>
                </div>
                <div className="rounded-xl border border-line bg-panel p-3">
                  <dt className="text-fg-3">{t("extreview.submission.format")}</dt>
                  <dd className="mt-1 font-bold">{submission.deliverable?.expectedFormat ?? t("extreview.submission.noFormat")}</dd>
                </div>
                <div className="rounded-xl border border-line bg-panel p-3">
                  <dt className="text-fg-3">{t("extreview.submission.submittedAt")}</dt>
                  <dd className="mt-1 font-bold tabular-nums">{formatDate(submission.submittedAt)}</dd>
                </div>
              </dl>

              {submission.evidenceRefs.length ? (
                <div className="mt-4">
                  <p className="text-xs font-semibold">{t("extreview.submission.evidence")}</p>
                  {imageRefs.length > 0 ? (
                    <div className="mt-2">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {imageRefs.map((reference, imageIndex) => {
                          const key = `${submission.id}:${imageIndex}`;
                          const placingHere = pinPlacementKey === key;
                          return (
                            <div key={`${reference}-${imageIndex}`} className="flex flex-col overflow-hidden rounded-xl border border-line bg-panel">
                              <div className="relative">
                                <a
                                  href={reference}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="group block"
                                  aria-label={t("extreview.evidence.openOriginal", { n: imageIndex + 1 })}
                                >
                                  <EvidenceImage reference={reference} index={imageIndex} />
                                  <span className="flex min-h-11 items-center justify-center gap-1 px-2 py-1.5 text-xs font-bold text-accent">
                                    {t("extreview.evidence.originalLabel")} <ExternalLink className="size-3" aria-hidden="true" />
                                  </span>
                                </a>
                                {placingHere ? (
                                  <button
                                    type="button"
                                    ref={(node) => node?.focus()}
                                    data-extreview-pin-surface={key}
                                    aria-label={formatI18nTemplate(
                                      bt(
                                        "이미지 {v0} 핀 위치 선택. 방향키로 옮기고 Enter로 확정해요",
                                        "Place feedback pin on image {v0}. Move with arrow keys, confirm with Enter",
                                      ),
                                      { v0: String(imageIndex + 1) },
                                    )}
                                    onClick={(event) => onPlacePin(submission.id, imageIndex, event)}
                                    onKeyDown={(event) => onMovePinWithKeyboard(submission.id, imageIndex, event)}
                                    className="absolute inset-0 z-20 cursor-crosshair bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                  />
                                ) : null}
                                {parsedPins.filter((pin) => pin.imageIndex === imageIndex).map((pin) => (
                                  <span
                                    key={pin.responseId}
                                    style={{ left: `${pin.xPercent}%`, top: `${pin.yPercent}%` }}
                                    title={`${pin.author} · ${pin.xPercent}% ${pin.yPercent}%`}
                                    className="pointer-events-none absolute z-10 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-card bg-warn text-xs font-bold text-on-accent tabular-nums"
                                  >
                                    {pin.number}
                                  </span>
                                ))}
                                {selectedPin?.submissionId === submission.id && selectedPin.imageIndex === imageIndex ? (
                                  <span
                                    data-extreview-draft-pin-marker="true"
                                    style={{ left: `${selectedPin.xPercent}%`, top: `${selectedPin.yPercent}%` }}
                                    aria-hidden="true"
                                    className="pointer-events-none absolute z-20 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-dashed border-accent bg-accent text-xs font-bold text-on-accent"
                                  >
                                    +
                                  </span>
                                ) : null}
                              </div>
                              {mayEditDraft ? (
                                <button
                                  type="button"
                                  aria-pressed={placingHere}
                                  onClick={() => onTogglePinPlacement(key)}
                                  className={cn(
                                    "flex min-h-11 items-center justify-center gap-1 border-t border-line px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                                    placingHere ? "bg-accent text-on-accent" : "bg-card text-fg-2 hover:bg-raised hover:text-fg",
                                  )}
                                >
                                  <MapPin className="size-3.5" aria-hidden="true" />
                                  {placingHere
                                    ? bt("이미지를 누르거나 방향키로 핀 이동", "Click image or use arrow keys")
                                    : formatI18nTemplate(bt("이미지 {v0} 핀 찍기", "Pin image {v0}"), { v0: String(imageIndex + 1) })}
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                      <ProductionHubDisclosure label={bt("미리보기·원본 열기 안내", "Preview & original guide")}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-2">
                            {t("extreview.evidence.previewLabel")}
                          </span>
                          <p>{t("extreview.evidence.previewNote")}</p>
                        </div>
                      </ProductionHubDisclosure>
                    </div>
                  ) : null}
                  {otherRefs.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {otherRefs.map((reference, refIndex) =>
                        isWebUrl(reference) ? (
                          <a
                            key={`${reference}-${refIndex}`}
                            href={reference}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                          >
                            {t("extreview.evidence.open")} <ExternalLink className="size-3.5" aria-hidden="true" />
                          </a>
                        ) : (
                          <span
                            key={`${reference}-${refIndex}`}
                            className="rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs text-fg-2"
                          >
                            {reference}
                          </span>
                        ),
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {submission.protectedEvidenceCount > 0 ? (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />
                  <p>{t("extreview.protected", { n: submission.protectedEvidenceCount })}</p>
                </div>
              ) : null}

              <ProductionHubDisclosure
                label={bt("검수 기준·리비전 해시", "Criteria & revision digest")}
                count={criteria.length > 0 ? criteria.length : undefined}
              >
                {criteria.length > 0 ? (
                  <div>
                    <p className="font-semibold text-fg">{t("extreview.submission.criteria")}</p>
                    <ul className="mt-2 space-y-1.5 leading-5 text-fg-2">
                      {criteria.map((criterion, criterionIndex) => (
                        <li key={`${criterion}-${criterionIndex}`} className="flex gap-2">
                          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />
                          <span>{criterion}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p className="text-fg-3">
                  {t("extreview.submission.digest")}{" "}
                  <span className="break-all font-mono" title={submission.revisionRef.digest}>
                    {submission.revisionRef.digest.slice(0, 24)}…
                  </span>
                </p>
              </ProductionHubDisclosure>
            </div>
          </article>
        );
      })}
      {view.submissions.length === 0 ? (
        <EmptyTeach icon={FileCheck2} title={t("extreview.empty.title")} desc={t("extreview.empty.desc")} />
      ) : null}
    </section>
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
}) {
  return (
    <section className="rounded-3xl border border-line bg-card p-5 sm:p-6">
      <h2 className="text-base font-semibold">{t("extreview.responses.title")}</h2>
      {view.review.responses.length > 0 ? (
        <div className="mt-3">
          <div role="group" aria-label={bt("결정 유형 필터", "Decision filter")} className="mb-2.5 flex flex-wrap gap-1.5">
            {([
              { id: "all" as const, label: bt("전체 의견", "All responses") },
              { id: "approve" as const, label: decisionLabel(t, "approve") },
              { id: "comment" as const, label: decisionLabel(t, "comment") },
              { id: "request-changes" as const, label: decisionLabel(t, "request-changes") },
            ]).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={decisionFilter === option.id}
                onClick={() => onSelectDecisionFilter(option.id)}
                className={cn(
                  "min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors",
                  decisionFilter === option.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg",
                )}
              >
                {option.label}
              </button>
            ))}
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
          {responseTags.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {responseTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onChangeResponseQuery(`#${tag}`)}
                  className={cn(
                    "min-h-11 rounded-full border px-3 text-xs font-bold transition-colors",
                    responseQuery === `#${tag}` ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-panel text-fg-2",
                  )}
                >
                  #{tag}
                </button>
              ))}
            </div>
          ) : null}
          <p className="mt-2 text-xs text-fg-3 tabular-nums">{t("extreview.search.count", { n: visibleResponses.length })}</p>
        </div>
      ) : null}
      <div className="mt-3 space-y-2">
        {visibleResponses.map((response) => {
          const parsedPin = parsePinCoordinateFromNote(response.note);
          const bodyText = parsedPin ? parsedPin.cleanNote : response.note;
          return (
            <article key={response.id} className="rounded-xl border border-line bg-panel p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold">{response.reviewerName}</p>
                  {parsedPin ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
                      <MapPin className="size-3" aria-hidden="true" />
                      X {parsedPin.xPercent}% · Y {parsedPin.yPercent}%
                    </span>
                  ) : null}
                </div>
                <span className={cn("rounded-full border px-2 py-0.5 text-xs font-bold", decisionTone(response.decision))}>
                  {decisionLabel(t, response.decision)}
                </span>
              </div>
              {bodyText ? <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-fg-2">{bodyText}</p> : null}
              <p className="mt-2 text-xs text-fg-3 tabular-nums">{formatDate(response.createdAt)}</p>
            </article>
          );
        })}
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
