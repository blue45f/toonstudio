import { catalogStatusText } from "./catalog-status-i18n";
import { apiFetch } from "@/platform/api";
import "./random-die.css";

import { ArrowRight, Dices, History, RefreshCw, Shuffle, SlidersHorizontal, Swords } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { Title } from "@/shared/lib/types";

import Link from "@/shared/navigation/router-link";
import { ATELIER_HORIZON_PAGE_HEROES_24 } from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { TitleCard } from "@/shared/components/title-card";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { RandomDie } from "./RandomDie";
import { getActiveI18nLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useSearchParams } from "@/shared/navigation/navigation";

interface RandomResponse {
  slug?: string | null;
}

interface TitleDetailResponse {
  title?: Title;
}

type RandomPhase = "loading" | "ready" | "empty" | "failed";

const MAX_PICK_HISTORY = 6;
const RANDOM_HERO = ATELIER_HORIZON_PAGE_HEROES_24["random-pick"];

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

  const [face, setFace] = useState(5);
  const lastFace = useRef(5);
  const reroll = () => {
    // 같은 면이 두 번 나오지 않게 굴린다(그림만 바뀐다, 고르는 일은 서버가 한다).
    const next = 1 + ((lastFace.current + 1 + Math.floor(Math.random() * 4)) % 6);
    lastFace.current = next;
    setFace(next);
    setReloadKey((value) => value + 1);
  };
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
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="dice"
        title={bt("뽑기", "Roll")}
        titleId="random-title"
        corner={<SiteContextualSubNav pathnameOverride="/random" />}
        action={{ label: bt("굴리기", "Roll"), icon: Dices, onSelect: reroll, disabled: phase === "loading" }}
        moreLabel={bt("더보기", "More")}
        more={[{ label: bt("조건 바꾸기", "Change filters"), icon: SlidersHorizontal, to: exploreHref }]}
      />
      <div className="mt-6">
        <RandomDie face={face} rolling={phase === "loading"} label={bt("주사위 굴리기", "Roll the die")} onRoll={reroll} />
      </div>
      <section aria-label={bt("뽑은 작품", "Rolled story")} aria-live="polite">
      {phase === "loading" ? (
        <div className="mx-auto mt-6 max-w-sm" role="status" aria-label={bt("랜덤 작품을 고르는 중", "Picking a random story")}>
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
              <RefreshCw size={14} aria-hidden="true" />{bt("다시 굴리기", "Roll again")}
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
        <div key={title.slug} className="random-pick mx-auto mt-6 max-w-sm space-y-4">
          <SurfaceTelemetryAudioHud
            testId="random-telemetry-hud"
            audioButtonTestId="random-telemetry-audio-btn"
            locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
            title={bt("랜덤 발견 텔레메트리", "Random roll telemetry")}
            summaryBadge={bt(`주사위 ${face}`, `Die ${face}`)}
            segments={[
              { id: "history", label: bt("누적 후보", "Rolled picks"), value: recentPicks.length, tone: "accent" },
              { id: "genres", label: bt("장르 태그", "Genres"), value: title.genres?.length ?? 0, tone: "good" },
              { id: "face", label: bt("주사위 눈", "Die value"), value: face, tone: "cool" },
            ]}
          />
          <TitleCard title={title} size="md" />
          <Link href={`/title/${title.slug}`} className={buttonClass({ variant: "outline", size: "md", className: "mt-4 min-h-11 w-full justify-center gap-1.5" })}>
            {bt("열기", "Open")}<ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      ) : null}
      </section>

      <div className="mx-auto mt-8 max-w-4xl">
        <AtelierPageVisualHero
          testId="random-atelier-visual-hero"
          imageSrc={RANDOM_HERO.src}
          imageAlt={bt(RANDOM_HERO.altKo, RANDOM_HERO.altEn)}
          eyebrow={bt(RANDOM_HERO.eyebrowKo, RANDOM_HERO.eyebrowEn)}
          title={bt(RANDOM_HERO.titleKo, RANDOM_HERO.titleEn)}
          subtitle={bt(RANDOM_HERO.subtitleKo, RANDOM_HERO.subtitleEn)}
          chips={RANDOM_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt(RANDOM_HERO.disclosureLabelKo, RANDOM_HERO.disclosureLabelEn)}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {bt(
              "현재 탐색 주소의 장르·상태 필터가 그대로 적용되어 원하는 범위 안에서 새 작품을 골라요.",
              "Active genre and status filters from the URL apply automatically so every roll stays within your preferences.",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {bt(
              "두 편 이상 뽑으면 아래 후보 기록이 열리며, 이전 후보로 바로 돌아가거나 두 작품을 나란히 비교할 수 있어요.",
              "After two or more rolls, the recent history strip opens so you can restore earlier picks or compare two titles side by side.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      {recentPicks.length >= 2 ? (
        <section
          data-testid="random-pick-history"
          aria-label={bt("방금 뽑은 후보 기록", "Recent rolled picks")}
          className="mx-auto mt-8 max-w-xl rounded-2xl border border-line bg-panel/60 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
              <History size={14} aria-hidden="true" className="text-accent" />
              {bt("방금 뽑은 것", "Recent rolls")}
            </span>
            {compareRecentHref ? (
              <Link
                href={compareRecentHref}
                data-testid="random-compare-recent-link"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/50"
              >
                <Swords size={13} aria-hidden="true" />
                {bt("둘 비교", "Compare 2")}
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
