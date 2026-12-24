import { MapPin } from "lucide-react";
import type { ExternalReviewAccess, ExternalReviewDecision } from "@toonstudio/contracts/production";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { parsePinCoordinateFromNote } from "./production-external-review-pin";
import { formatProductionDateTime } from "./production-format";
import { hubText } from "./production-hub-text";

const DECISION_TONE: Readonly<Record<ExternalReviewDecision, string>> = {
  approve: "text-good",
  "request-changes": "text-bad",
  comment: "text-accent",
};

/** 외부 검수 링크로 받은 응답. 모르는 사람이 쓴 글이라 글자로만 그리고 번역으로도 보내지 않는다. */
export function ExternalReviewResponseNotes({ access }: { readonly access: ExternalReviewAccess }) {
  const bt = useBilingual("ExternalReviewResponseNotes");
  const newestFirst = [...access.responses].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const decisionLabel: Readonly<Record<ExternalReviewDecision, string>> = {
    approve: bt("승인", "Approved"),
    "request-changes": bt("수정 요청", "Changes requested"),
    comment: bt("의견", "Comment"),
  };
  return <>
    <p className="mt-2 text-xs text-fg-2">{formatI18nTemplate(hubText("응답 {v0}건 · 최근 접근 {v1}"), { v0: access.responses.length, v1: formatProductionDateTime(access.lastAccessedAt, hubText("미정")) })}</p>
    {newestFirst.length > 0 ? <details open className="mt-2 border-t border-line pt-1">
      <summary className="min-h-11 cursor-pointer py-2.5 text-xs font-semibold text-fg">{bt("받은 응답", "Responses received")}</summary>
      <p className="text-xs text-fg-3">{bt("링크를 연 사람이 직접 적은 이름과 글이에요.", "Names and comments are typed by whoever opened the link.")}</p>
      <ol className="m-0 mt-1 list-none divide-y divide-line p-0">
        {newestFirst.map((response) => {
          const pinned = parsePinCoordinateFromNote(response.note);
          const text = pinned ? pinned.cleanNote : response.note;
          return <li key={response.id} className="py-2 text-xs">
            <p className="m-0 flex flex-wrap items-baseline gap-x-2">
              <strong className={cn("font-bold", DECISION_TONE[response.decision])}>{decisionLabel[response.decision] ?? response.decision}</strong>
              <bdi className="font-semibold text-fg [overflow-wrap:anywhere]">{response.reviewerName}</bdi>
              <time className="tabular-nums text-fg-3" dateTime={response.createdAt}>{formatProductionDateTime(response.createdAt, response.createdAt)}</time>
            </p>
            {pinned ? <p className="m-0 mt-1 flex items-center gap-1 font-semibold tabular-nums text-accent">
              <MapPin className="size-3" aria-hidden="true" />
              {formatI18nTemplate(bt("이미지 {n} · 가로 {x}% · 세로 {y}%", "Image {n} · {x}% across · {y}% down"), { n: pinned.imageIndex + 1, x: pinned.xPercent, y: pinned.yPercent })}
            </p> : null}
            {text ? <p dir="auto" className="m-0 mt-1 whitespace-pre-wrap text-fg-2 [overflow-wrap:anywhere]">{text}</p> : null}
          </li>;
        })}
      </ol>
    </details> : null}
  </>;
}
