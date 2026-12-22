import { communityStatusText } from "../community-status-i18n";
import { ArrowRight, MessageCircle, Search, X } from "lucide-react";
import { type FormEvent, useId } from "react";
import { useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { TypographicCover } from "@/shared/components/typographic-cover";
import { SceneEmpty } from "../public/SceneEmpty";
import { useCommunityResource } from "../use-community-resource";
import { COMMUNITY_SCOPE_LABEL, COMMUNITY_SORT_OPTIONS, getCommunityScopeTargetLink, parseCommunitySort } from "@/shared/lib/community-ui";

export type DirectoryScope = "title" | "author" | "pencafe";
interface Board { scope: DirectoryScope; targetId: string; targetLabel: string }
interface BoardResponse { items: Board[] }

const EMPTY_DESTINATION = {
  title: { href: "/discover", label: "이야기 나눌 작품 찾기" },
  author: { href: "/authors", label: "좋아하는 작가 찾기" },
  pencafe: { href: "/community/cafes", label: "회원 카페 둘러보기" },
} as const;

/** A category is a directory, not a single-target post feed. Target validation stays intact. */
export function CommunityScopeDirectory({ scope }: { scope: DirectoryScope }) {
  const [params, setParams] = useSearchParams();
  const searchId = useId();
  const sortId = useId();
  const query = (params.get("q") ?? "").slice(0, 120);
  const sort = parseCommunitySort(params.get("sort"));
  const request = new URLSearchParams({ scope, sort, limit: "60" });
  if (query.trim()) request.set("q", query.trim());
  const { data, loading, error, notFound, reload } = useCommunityResource<BoardResponse>(
    `/api/community/boards?${request.toString()}`,
    communityStatusText("community.status.scope.loadFailed", "커뮤니티 목록을 불러오지 못했어요."),
  );
  const malformed = data !== null && !Array.isArray(data.items);
  const boards = Array.isArray(data?.items) ? data.items.filter((board) => board
    && board.scope === scope && typeof board.targetId === "string" && board.targetId.trim()
    && typeof board.targetLabel === "string" && board.targetLabel.trim()).slice(0, 60) : [];
  const destination = EMPTY_DESTINATION[scope];
  const update = (key: string, value: string) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    update("q", String(new FormData(event.currentTarget).get("q") ?? "").trim().slice(0, 120));
  };

  return (
    <section aria-label={`${COMMUNITY_SCOPE_LABEL[scope]} 대화 목록`} className="space-y-5">
      <form onSubmit={submit} role="search" aria-label="커뮤니티 이름 검색" className="flex items-center gap-2">
        <label htmlFor={searchId} className="sr-only">{COMMUNITY_SCOPE_LABEL[scope]} 이름 검색</label>
        <input id={searchId} key={`${scope}:${query}`} name="q" type="search" maxLength={120} defaultValue={query}
          placeholder="이름 검색" className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 text-base text-fg focus-visible:outline-2 focus-visible:outline-accent sm:text-sm" />
        <button type="submit" aria-label="검색" className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"><Search size={18} aria-hidden="true" /></button>
        {query && <button type="button" aria-label="검색 지우기" onClick={() => update("q", "")} className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2 hover:text-fg"><X size={18} aria-hidden="true" /></button>}
        <label htmlFor={sortId} className="sr-only">정렬</label>
        <select id={sortId} value={sort} onChange={(event) => update("sort", event.target.value)} className="min-h-11 shrink-0 rounded-lg border border-line bg-canvas px-2 text-sm text-fg">
          {COMMUNITY_SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </form>

      {error || notFound || malformed ? <ErrorState title={communityStatusText("community.status.scope.loadFailed", "커뮤니티 목록을 불러오지 못했어요.")}
        message={communityStatusText("community.status.scope.loadFailedMessage", "잠시 후 다시 시도해 주세요. 통합 커뮤니티와 작품 탐색은 아래 링크로 계속 이용할 수 있어요.")} onRetry={reload} />
        : loading ? <div role="status" className="space-y-3"><span className="sr-only">대화가 있는 커뮤니티를 찾고 있어요…</span><div aria-hidden="true" className="space-y-3"><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /><div className="skeleton h-20 rounded-xl" /></div></div>
          : boards.length ? <>
            <p role="status" className="text-xs tabular-nums text-fg-2">{boards.length}개</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-ink-stagger>
              {boards.map((board) => <Link key={`${board.scope}:${board.targetId}`} href={getCommunityScopeTargetLink(board.scope, board.targetId, board.targetLabel)}
                className="ink-frame group flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card/80 transition-colors duration-150 hover:bg-card focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none">
                <TypographicCover title={board.targetLabel} seed={`${board.scope}:${board.targetId}`} eyebrow={COMMUNITY_SCOPE_LABEL[scope]} className="h-20 w-full shrink-0" />
                <span className="flex min-w-0 flex-1 items-center gap-3.5 p-4">
                  <MessageCircle size={18} aria-hidden="true" className="shrink-0 text-fg-2" />
                  <span className="min-w-0 flex-1"><strong className="block break-words text-sm font-semibold text-fg">{board.targetLabel}</strong><span className="mt-1 block text-xs text-fg-2">작품과 대화 살펴보기</span></span>
                  <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent motion-reduce:transition-none" />
                </span>
              </Link>)}
            </div>
          </> : <SceneEmpty scene={query ? "seek" : "harbor"} text={query ? communityStatusText("community.status.scope.searchEmpty", "검색한 이름의 대화가 아직 없어요") : communityStatusText("community.status.scope.empty", "아직 등록된 대화가 없어요")} />}
      <nav aria-label="커뮤니티 탐색 이어가기" className="flex flex-wrap gap-3">
        <Link href={destination.href} className="ink-arrow inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-4 text-sm font-medium text-accent hover:bg-raised">{destination.label}<ArrowRight size={15} aria-hidden="true" /></Link>
        <Link href="/community" className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm text-fg-2 hover:text-fg">통합 커뮤니티로 돌아가기</Link>
      </nav>
    </section>
  );
}
