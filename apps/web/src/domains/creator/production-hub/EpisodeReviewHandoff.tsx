import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { Link } from "react-router-dom";

import { episodePublishQcReviewHref, parseEpisodePublishQcSnapshot } from "./production-publish-qc-link";
import { PRODUCTION_SAMPLE_PROJECT_ID } from "./production-sample-journey";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 링크를 만들 때의 참고 정보다. 이 값으로 권한, 승인 여부, 게시 설정, 편집 중인 파일을 변경하지 않는다. */
export default function EpisodeReviewHandoff({ params }: { readonly params: URLSearchParams }) {
  const bt = useBilingual("EpisodeReviewHandoff");
  if (["id", "handoff", "seriesId", "challengeId", "titleId", "result"].some((key) => params.has(key))) return null;
  const snapshot = parseEpisodePublishQcSnapshot(params);
  if (!snapshot) return null;
  const number = /^episode-([1-9]\d{0,4})$/u.exec(snapshot.episodeId)?.[1];
  const sample = snapshot.projectId === PRODUCTION_SAMPLE_PROJECT_ID;
  const items = [
    [bt("통과", "Passed"), snapshot.passedIds.length],
    [bt("남음", "Open"), snapshot.blockedIds.length],
    [bt("해당 없음", "Not applicable"), snapshot.skippedIds.length],
  ] as const;
  return (
    <aside aria-label={bt("연재 관리에서 가져온 점검 내역", "Checks from series management")}
      className="mx-auto max-w-screen-xl border-b border-line bg-panel px-4 py-3 text-fg sm:px-6"
      data-episode-review-handoff={sample ? "sample" : "team"}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="inline-flex items-center gap-2 font-semibold">
          <ClipboardCheck className="size-5 shrink-0 text-accent" aria-hidden="true" />
          {sample && <span className="text-xs text-fg-2">{bt("예시 작품", "Sample")}</span>}
          {number ? formatI18nTemplate(bt("{v0}화 점검 기록", "Episode {v0} checks"), { v0: number }) : bt("회차 점검 기록", "Episode checks")}
        </p>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {items.map(([label, count]) => (
            <div key={label} className="flex items-baseline gap-1.5">
              <dt className="text-fg-2">{label}</dt>
              <dd className="m-0 font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
        <Link className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent" to={episodePublishQcReviewHref(snapshot)}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          {number ? formatI18nTemplate(bt("{v0}화로 돌아가기", "Back to episode {v0}"), { v0: number }) : bt("회차로 돌아가기", "Back to episode")}
        </Link>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
        {sample
          ? bt("연습용 점검 기록이에요. 아래에서 선택하는 원고와 게시 설정은 내 작품에 적용돼요.",
            "These checks are a sample. The pages and publishing settings you choose below apply to your own work.")
          : bt("링크를 만들 때의 기록이에요. 원고는 자동으로 옮겨지지 않아요. 게시 전에 해당 회차에서 최신 상태를 확인하세요.",
            "Checks reflect when this link was created. Pages are not transferred. Recheck the episode before publishing.")}
      </p>
    </aside>
  );
}
