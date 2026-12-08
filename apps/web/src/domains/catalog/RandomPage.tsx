import { catalogStatusText } from "./catalog-status-i18n";
import { apiFetch } from "@/platform/api";
import { ArrowRight, History, RefreshCw, Shuffle, SlidersHorizontal, Swords } from "lucide-react";
import { useEffect, useState } from "react";

import type { Title } from "@/shared/lib/types";

import Link from "@/shared/navigation/router-link";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { TitleCard } from "@/shared/components/title-card";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSearchParams } from "@/shared/navigation/navigation";

interface RandomResponse {
  slug?: string | null;
}

interface TitleDetailResponse {
  title?: Title;
}

type RandomPhase = "loading" | "ready" | "empty" | "failed";

const MAX_PICK_HISTORY = 6;

export function RandomPage() {
  const bt = useBilingual("RandomPage");
  const sp = useSearchParams();
  const query = sp.toString();
  const [title, setTitle] = useState<Title | null>(null);
  const [recentPicks, setRecentPicks] = useState<readonly Title[]>([]);
  const [phase, setPhase] = useState<RandomPhase>("loading");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setPhase("loading");
    setTitle(null);

    const load = async () => {
      const randomUrl = query ? `/api/random?${query}` : "/api/random";
      const response = await apiFetch(randomUrl, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("random failed");
      const random = (await response.json()) as RandomResponse;
      if (!random.slug) {
        if (alive) setPhase("empty");
        return;
      }
      const detail = await apiFetch(`/api/titles/${encodeURIComponent(random.slug)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!detail.ok) throw new Error("detail failed");
      const detailJson = (await detail.json()) as TitleDetailResponse;
      if (!detailJson.title) throw new Error("detail title missing");
      if (alive) {
        const picked = detailJson.title;
        setTitle(picked);
        setRecentPicks((prev) => {
          const next = [picked, ...prev.filter((item) => item.slug !== picked.slug)];
          return next.slice(0, MAX_PICK_HISTORY);
        });
        setPhase("ready");
      }
    };

    load().catch((error: unknown) => {
      if (!alive || controller.signal.aborted || (error as Error)?.name === "AbortError") return;
      setPhase("failed");
    });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [query, reloadKey]);

  const reroll = () => setReloadKey((value) => value + 1);
  const restorePick = (picked: Title) => {
    setTitle(picked);
    setPhase("ready");
  };
  const exploreHref = query ? `/explore?${query}` : "/explore";
  const compareRecentHref =
    recentPicks.length >= 2 && recentPicks[0] && recentPicks[1]
      ? `/compare?a=${encodeURIComponent(recentPicks[0].slug)}&b=${encodeURIComponent(recentPicks[1].slug)}`
      : null;

  return (
    <Container size="wide" className="py-10 sm:py-14">
      <SiteContextualSubNav pathnameOverride="/random" className="mb-6" />
      <header className="mx-auto max-w-2xl text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl border border-accent/30 bg-accent-soft text-accent">
          <Shuffle size={26} className={phase === "loading" ? "text-accent transition-transform duration-200 motion-reduce:transition-none" : ""} aria-hidden="true" />
        </span>
        <p className="eyebrow mt-4 text-accent">RANDOM DISCOVERY</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-fg sm:text-4xl">
          {bt("한 편 골라드릴게요", "Here is one story pick")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-fg-3">
          {bt(
            "바로 이동하지 않고 먼저 보여드려요. 마음에 들면 열고, 아니면 다시 뽑으면 돼요.",
            "Preview the pick right here before leaving. Open it if it clicks, or roll again.",
          )}
        </p>
      </header>

      <section aria-label={bt("랜덤 작품 미리보기", "Random title preview")}>
      {phase === "loading" ? (
        <div className="mx-auto mt-8 max-w-sm" role="status" aria-label={bt("랜덤 작품을 고르는 중", "Picking a random story")}>
          <div className="skeleton aspect-[3/4] rounded-2xl" />
          <div className="mt-3 space-y-2"><div className="skeleton h-4 w-3/4" /><div className="skeleton h-3 w-1/2" /></div>
        </div>
      ) : phase === "empty" ? (
        <div className="mx-auto mt-8 max-w-lg">
          <ActionableEmptyState
            art="search"
            icon={Shuffle}
            title={catalogStatusText("catalog.status.random.emptyTitle", "조건에 맞는 작품이 없어요")}
            description={catalogStatusText("catalog.status.random.emptyDescription", "지금 조건으로는 뽑을 작품이 없어요. 조건을 바꾸면 새 작품을 만날 수 있어요.")}
            primary={{ href: exploreHref, label: bt("탐색에서 조건 바꾸기", "Change filters in Explore") }}
          >
            <button type="button" onClick={reroll} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}>
              <RefreshCw size={14} aria-hidden="true" />{bt("다시 뽑기", "Roll again")}
            </button>
          </ActionableEmptyState>
        </div>
      ) : phase === "failed" ? (
        <div className="mx-auto mt-8 max-w-lg">
          <ErrorState
            title={catalogStatusText("catalog.status.random.loadFailedTitle", "랜덤 작품을 불러오지 못했어요")}
            message={catalogStatusText("catalog.status.random.loadFailedMessage", "네트워크나 서버 문제로 데이터를 가져오지 못했어요. 잠시 뒤 다시 시도해 보세요.")}
            onRetry={reroll}
          />
          <Link href={exploreHref} className="mt-3 flex min-h-11 items-center justify-center gap-1.5 text-sm font-semibold text-fg-3 hover:text-accent">
            <SlidersHorizontal size={14} aria-hidden="true" />{bt("탐색으로 가기", "Go to Explore")}
          </Link>
        </div>
      ) : title ? (
        <div className="mx-auto mt-8 max-w-sm">
          <TitleCard title={title} size="md" />
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Link href={`/title/${title.slug}`} className={buttonClass({ variant: "solid", size: "md", className: "min-h-11 justify-center gap-1.5" })}>
              {bt("이 작품 보기", "Open story")}<ArrowRight size={15} aria-hidden="true" />
            </Link>
            <button type="button" onClick={reroll} className={buttonClass({ variant: "outline", size: "md", className: "min-h-11 justify-center gap-1.5" })}>
              <RefreshCw size={15} aria-hidden="true" />{bt("다시 뽑기", "Roll again")}
            </button>
          </div>
          <Link href={exploreHref} className="mt-3 flex min-h-11 items-center justify-center gap-1.5 text-sm font-semibold text-fg-3 hover:text-accent">
            <SlidersHorizontal size={14} aria-hidden="true" />{bt("조건 바꾸기", "Change filters")}
          </Link>
        </div>
      ) : null}
      </section>

      {recentPicks.length >= 2 ? (
        <section
          data-testid="random-pick-history"
          aria-label={bt("방금 뽑은 후보 기록", "Recent rolled picks")}
          className="mx-auto mt-8 max-w-xl rounded-2xl border border-line bg-panel/60 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
              <History size={14} aria-hidden="true" className="text-accent" />
              {bt("방금 스쳐간 작품 다시 보기", "Revisit recent rolls")}
            </span>
            {compareRecentHref ? (
              <Link
                href={compareRecentHref}
                data-testid="random-compare-recent-link"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/50"
              >
                <Swords size={13} aria-hidden="true" />
                {bt("최근 2편 맞비교", "Compare last 2 picks")}
              </Link>
            ) : null}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {recentPicks.map((item) => {
              const active = title?.slug === item.slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  data-testid={`random-history-item-${item.slug}`}
                  aria-pressed={active}
                  onClick={() => restorePick(item)}
                  className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-medium transition-colors ${
                    active
                      ? "border-accent bg-accent-soft font-semibold text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {item.title}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </Container>
  );
}
