// 창작 챌린지 — 진행 중 주제 카드(D-day) + 챌린지별 참여작 그리드 + 참여 3단계 안내.
import { QueryInput } from "@/shared/components/QueryInput";
import { CalendarClock, ChevronDown, FileSpreadsheet, LayoutGrid, Lightbulb, PenLine, Search, Share2, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

import { buildChallengesScheduleCsv } from "./challenges/challenge-schedule-csv";
import { ChallengeArenaVisualHud } from "./challenges/ChallengeArenaVisualHud";
import { CreateChallengesAudioVisualHero } from "./challenges/CreateChallengesAudioVisualHero";
import { WorkGridSkeleton } from "./creator-community-ui";
import { buildStudioHref } from "./creator-studio-links";
import { ChallengeSparkRemixBar } from "./editorial-remix/pacing/ChallengeSparkRemixBar";
import {
  buildThreeCutStoryboardSeedPacket,
  deconstructFreshIdeasThesis,
  generateFiveOrthogonalLenses,
  ingestFreshIdeasSources,
  stagePendingStudioScriptSeed,
  type SparkToFreshIdeasHandoffPacket,
  type StoryboardCutCountOption,
} from "./public/editorial-remix-bridges";
import { challengeScene } from "./publishing/challenge-scenes";
import { SHOWCASE_HOME_PATH, showcaseChallengeHref } from "./publishing/showcase-links";
import { ShowcaseRail } from "./publishing/ShowcaseRail";
import {
  ShowcaseEmptyState,
  ShowcaseStepStrip,
  ShowcaseUnavailableState,
  type ShowcaseStep,
} from "./publishing/ShowcaseStates";
import { ShowcaseWorkGrid } from "./publishing/ShowcaseWorkGrid";
import { useShowcaseResource } from "./publishing/use-showcase-resource";

import { CountUp } from "@/shared/components/count-up";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SharePageButton } from "@/shared/components/share-page-button";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  challengeDday,
  getChallenge,
  listChallenges,
  type ChallengeSummary,
  type WorkSummary,
} from "@/platform/creator-client";

const URGENT_DDAY = 3;
const FIRST_SCREEN_ONGOING_LIMIT = 3;
/** 이보다 많을 때만 검색란을 처음부터 보인다. 적을 때는 더보기의 "챌린지 찾기"로 연다. */
const SEARCH_FROM = 8;
const CHALLENGE_RAIL_ITEM = "w-[78%] min-[480px]:w-[46%]";
const CHALLENGE_RAIL_GRID = "sm:grid-cols-2 lg:grid-cols-3";

function ChallengeDisclosure({
  title,
  titleId,
  badge,
  testId,
  initialOpen = false,
  className,
  children,
}: {
  readonly title: string;
  readonly titleId?: string;
  readonly badge?: string | number;
  readonly testId?: string;
  readonly initialOpen?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = detailsRef.current;
    if (details && initialOpen) details.open = true;
  }, [initialOpen]);
  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
    details.addEventListener("keydown", closeOnEscape);
    return () => details.removeEventListener("keydown", closeOnEscape);
  }, []);
  const labelContent = (
    <>
      <span>{title}</span>
      {badge !== undefined ? (
        <span className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
          {badge}
        </span>
      ) : null}
    </>
  );
  return (
    <details
      ref={detailsRef}
      data-testid={testId}
      className={cn("group border-y border-line [word-break:keep-all]", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {titleId ? (
          <h2 id={titleId} className="m-0 inline-flex items-center gap-2 text-sm font-bold text-fg-2">
            {labelContent}
          </h2>
        ) : (
          <span className="inline-flex items-center gap-2">{labelContent}</span>
        )}
        <ChevronDown
          size={15}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="pb-4 pt-2">{children}</div>
    </details>
  );
}

function DdayChip({ endsAt }: { endsAt: string | null }) {
  const bt = useBilingual("CreateChallengesPage");
  const dday = challengeDday(endsAt);
  const base = "numeral inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-xs font-semibold leading-none";
  if (dday == null) {
    return (
      <span className={cn(base, "border-line bg-raised text-fg-2")}>
        <CalendarClock size={11} aria-hidden /> {bt("상시", "Always open")}
      </span>
    );
  }
  if (dday < 0) {
    return <span className={cn(base, "border-line bg-raised text-fg-3")}>{bt("종료", "Ended")}</span>;
  }
  return (
    <span className={cn(base, dday <= URGENT_DDAY ? "border-warn/35 bg-warn/10 text-warn" : "border-accent/30 bg-accent-soft text-fg")}>
      <CalendarClock size={11} aria-hidden />
      {dday === 0 ? bt("오늘 마감", "Ends today") : `D-${dday}`}
    </span>
  );
}

function formatChallengePeriodDay(iso: string | null): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const locale = getCurrentUiLocale().toLowerCase().startsWith("ko") ? "ko-KR" : "en-US";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Seoul",
    month: "short",
    day: "numeric",
  }).format(new Date(time));
}

function ChallengePeriodLine({ challenge }: { challenge: ChallengeSummary }) {
  const bt = useBilingual("CreateChallengesPage");
  const start = formatChallengePeriodDay(challenge.startsAt);
  const end = formatChallengePeriodDay(challenge.endsAt);
  if (!start && !end) return null;
  const label =
    start && end
      ? `${start} ~ ${end}`
      : end
        ? bt(`마감 ${end}`, `Ends ${end}`)
        : bt(`${start}부터 시작`, `Starts ${start}`);
  return (
    <span className="numeral text-xs text-fg-3 tabular-nums">
      <span className="sr-only">{bt("기간", "Period")} </span>{label}
    </span>
  );
}

function ChallengeCard({
  challenge,
  active,
  onSelect,
}: {
  challenge: ChallengeSummary;
  active: boolean;
  onSelect: () => void;
}) {
  const bt = useBilingual("CreateChallengesPage");
  const dday = challengeDday(challenge.endsAt);
  const note = dday == null
    ? bt("상시", "Always open")
    : dday < 0
      ? bt("종료", "Ended")
      : dday === 0
        ? bt("오늘 마감", "Ends today")
        : `D-${dday}`;
  return (
    <PictureTile
      scene={challengeScene(challenge)}
      label={challenge.title}
      note={note}
      selected={active}
      onSelect={onSelect}
    />
  );
}

function ChallengeListSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: FIRST_SCREEN_ONGOING_LIMIT }, (_, index) => (
        <div key={index}>
          <span className="skeleton block aspect-[4/3] w-full rounded-xl" />
          <span className="skeleton mt-3 block h-5 w-2/3" />
        </div>
      ))}
    </div>
  );
}

function stageChallengeSparkScriptSeed(packet: SparkToFreshIdeasHandoffPacket): void {
  const bundle = ingestFreshIdeasSources([
    {
      id: packet.handoffId,
      title: packet.sourceTitleKo,
      kind: "visual-diagram",
      content: packet.sourceContentKo,
    },
  ]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
    preferredLensId: packet.recommendedCoreLensId,
  });
  const selectedLens = lenses[packet.recommendedLensIndex] ?? lenses[0]!;
  const storyboard = buildThreeCutStoryboardSeedPacket({
    lens: selectedLens,
    sourceTitle: packet.challengeTitle,
    cutCountOption: packet.recommendedCutCount,
    register: "haeyo",
  });
  stagePendingStudioScriptSeed({
    publicTemplate: true,
    packetId: storyboard.packetId,
    sourceLabelKo: `${packet.challengeTitle} · ${packet.moodLabelKo} (${packet.recommendedCutCount}컷 스파크)`,
    scriptText: storyboard.scriptText,
    cutCount: storyboard.canvasSeed.totalCutCount,
    dialogueCount: storyboard.canvasSeed.totalDialogueCount,
  });
}

function stageChallengeFallbackScriptSeed(
  challenge: ChallengeSummary,
  cutCount: StoryboardCutCountOption,
): void {
  const title = challenge.title.trim() || "주간 챌린지";
  const theme = challenge.theme.trim() || title;
  const bundle = ingestFreshIdeasSources([
    {
      id: `challenge-studio-${challenge.id}-${cutCount}c`,
      title,
      kind: "article",
      content: `챌린지 주제: ${theme}`,
    },
  ]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
    preferredLensId: "personal-story-hook",
  });
  const selectedLens = lenses[1] ?? lenses[0]!;
  const storyboard = buildThreeCutStoryboardSeedPacket({
    lens: selectedLens,
    sourceTitle: title,
    cutCountOption: cutCount,
    register: "haeyo",
  });
  stagePendingStudioScriptSeed({
    publicTemplate: true,
    packetId: storyboard.packetId,
    sourceLabelKo: `${title} (${cutCount}컷 챌린지 시드)`,
    scriptText: storyboard.scriptText,
    cutCount: storyboard.canvasSeed.totalCutCount,
    dialogueCount: storyboard.canvasSeed.totalDialogueCount,
  });
}

function JoinFromStudioLink({ challenge }: { readonly challenge: ChallengeSummary }) {
  const bt = useBilingual("CreateChallengesPage");
  return (
    <Link
      href={buildStudioHref({ challengeId: challenge.id })}
      data-no-sfx
      className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
    >
      <PenLine size={14} aria-hidden />
      {bt("스튜디오에서 참여하기", "Join from Studio")}
    </Link>
  );
}

function ChallengeEntries({ challenge }: { challenge: ChallengeSummary }) {
  const bt = useBilingual("CreateChallengesPage");
  const entries = useShowcaseResource<WorkSummary[]>(
    JSON.stringify(["challenge-entries", challenge.slug]),
    async (signal) => (await getChallenge(challenge.slug, signal)).works,
    bt("참여작을 불러오지 못했어요.", "Couldn't load the entries."),
  );

  if (entries.status === "error") {
    return (
      <ShowcaseUnavailableState
        title={bt("참여작을 잠시 불러올 수 없어요", "Entries are temporarily unavailable")}
        detail={entries.error}
        onRetry={entries.reload}
        actions={<JoinFromStudioLink challenge={challenge} />}
      />
    );
  }
  if (entries.status !== "ready") return <WorkGridSkeleton count={5} />;
  if (entries.data.length === 0) {
    return (
      <ShowcaseEmptyState
        scene="draw"
        title={bt("아직 참여작이 없어요.", "No entries yet.")}
        action={challenge.state === "ended" ? undefined : <JoinFromStudioLink challenge={challenge} />}
      />
    );
  }
  return <ShowcaseWorkGrid works={entries.data} resetKey={challenge.slug} />;
}

export function CreateChallengesPage() {
  const bt = useBilingual("CreateChallengesPage");
  useDocumentTitle(bt("창작 챌린지", "Creator challenges"));
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedKey = searchParams.get("c") ?? "";
  const themeQuery = searchParams.get("q") ?? "";
  const challengesResource = useShowcaseResource<ChallengeSummary[]>(
    "challenges",
    (signal) => listChallenges(signal),
    bt("챌린지 목록을 불러오지 못했어요.", "Couldn't load the challenge list."),
  );

  const steps: readonly ShowcaseStep[] = [
    {
      icon: Lightbulb,
      title: bt("이번 주 주제 확인", "Check this week's theme"),
      description: bt("카드를 누르면 주제와 마감일, 다른 참여작을 볼 수 있어요.", "Tap a card to see the theme, deadline and other entries."),
    },
    {
      icon: PenLine,
      title: bt("스튜디오에서 참여", "Join from the Studio"),
      description: bt("‘스튜디오에서 참여하기’로 열면 챌린지에 자동으로 연결된 새 작품이 준비돼요.", "“Join from Studio” opens a new work already linked to the challenge."),
    },
    {
      icon: Share2,
      title: bt("공개하고 응원 받기", "Publish and get cheers"),
      description: bt("발행하면 참여작 목록과 갤러리에 함께 소개되고 좋아요·댓글을 받을 수 있어요.", "Published entries appear here and in the gallery, ready for likes and comments."),
    },
  ];

  const challenges = useMemo(
    () => (challengesResource.status === "ready" ? challengesResource.data : []),
    [challengesResource],
  );
  const filteredChallenges = useMemo(() => {
    const q = themeQuery.trim().toLowerCase();
    if (!q) return challenges;
    return challenges.filter((item) => `${item.title} ${item.theme}`.toLowerCase().includes(q));
  }, [challenges, themeQuery]);

  const ongoing = filteredChallenges.filter((c) => c.state !== "ended");
  const ended = filteredChallenges.filter((c) => c.state === "ended");
  const selected =
    filteredChallenges.find((c) => c.slug === selectedKey || c.id === selectedKey)
    ?? ongoing[0]
    ?? filteredChallenges[0]
    ?? null;
  const primaryOngoing = ongoing.slice(0, FIRST_SCREEN_ONGOING_LIMIT);
  const overflowOngoing = ongoing.slice(FIRST_SCREEN_ONGOING_LIMIT);
  const overflowHasSelected = Boolean(selected && overflowOngoing.some((item) => item.id === selected.id));
  const openChallenge = selected && selected.state !== "ended" ? selected : null;
  const stagedSparkKeyRef = useRef<string | null>(null);
  const sparkContainerRef = useRef<HTMLDivElement | null>(null);

  const handleSparkToFreshIdeas = (packet: SparkToFreshIdeasHandoffPacket) => {
    stageChallengeSparkScriptSeed(packet);
    stagedSparkKeyRef.current = `${packet.challengeId}:${packet.recommendedCutCount}`;
  };

  useEffect(() => {
    const container = sparkContainerRef.current;
    if (!container || !selected || selected.state === "ended") return;
    const onCaptureStudioCta = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest('[data-testid="challenge-spark-studio-cta"]')) return;
      const isFourCut = Boolean(
        container.querySelector('[data-testid="challenge-spark-cut-count-4"][aria-pressed="true"]'),
      );
      const activeCutCount: StoryboardCutCountOption = isFourCut ? 4 : 3;
      const nextKey = `${selected.id}:${activeCutCount}`;
      if (stagedSparkKeyRef.current === nextKey) return;
      stageChallengeFallbackScriptSeed(selected, activeCutCount);
      stagedSparkKeyRef.current = nextKey;
    };
    container.addEventListener("click", onCaptureStudioCta, true);
    return () => container.removeEventListener("click", onCaptureStudioCta, true);
  }, [selected]);

  const handleBeforeJoinFromStudio = (challenge: ChallengeSummary) => {
    if (stagedSparkKeyRef.current?.startsWith(`${challenge.id}:`)) return;
    stageChallengeFallbackScriptSeed(challenge, 3);
    stagedSparkKeyRef.current = `${challenge.id}:3`;
  };

  const select = (challenge: ChallengeSummary) => {
    const params = new URLSearchParams(searchParams);
    params.set("c", challenge.slug);
    setSearchParams(params, { replace: true });
  };

  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchShown = searchOpen || themeQuery !== "" || challenges.length > SEARCH_FROM;
  const openSearch = () => {
    setSearchOpen(true);
    // 메뉴가 닫히며 초점을 되돌린 다음에 입력란으로 옮긴다.
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };
  const updateThemeQuery = (nextQ: string) => {
    const params = new URLSearchParams(searchParams);
    if (!nextQ.trim()) params.delete("q");
    else params.set("q", nextQ);
    setSearchParams(params, { replace: true });
  };

  const handleExportCsv = () => {
    const source = filteredChallenges.length > 0 ? filteredChallenges : challenges;
    if (source.length === 0) return;
    const nowIso = new Date().toISOString();
    const csv = buildChallengesScheduleCsv(source);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-challenges-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Container size="wide" className="space-y-4 py-4 sm:space-y-5 sm:py-6">
      <SceneHead
        scene="champion"
        size="strip"
        title={bt("창작 챌린지", "Challenges")}
        action={openChallenge ? {
          label: bt("스튜디오에서 참여하기", "Join from Studio"),
          icon: PenLine,
          to: buildStudioHref({ challengeId: openChallenge.id }),
          onSelect: () => handleBeforeJoinFromStudio(openChallenge),
        } : undefined}
        moreLabel={bt("더보기", "More")}
        more={[
          { id: "gallery", label: bt("창작 갤러리", "Creator gallery"), icon: LayoutGrid, to: SHOWCASE_HOME_PATH },
          ...(challenges.length > 0
            ? [{ id: "find", label: bt("챌린지 찾기", "Find a challenge"), icon: Search, onSelect: openSearch },
              { id: "csv", label: bt("챌린지 일정 CSV", "Schedule CSV"), icon: FileSpreadsheet, onSelect: handleExportCsv }]
            : []),
        ]}
      />

      <CreateChallengesAudioVisualHero
        ongoingCount={ongoing.length}
        totalEntries={challenges.reduce((sum, item) => sum + Math.max(0, item.entries), 0)}
        activeChallengeTitle={selected?.title ?? null}
      />
      <PageExtra>
        <ShowcaseStepStrip label={bt("챌린지 참여 방법", "How to join a challenge")} steps={steps} />
      </PageExtra>

      {challengesResource.status === "error" ? (
        <ShowcaseUnavailableState
          title={bt("챌린지를 잠시 불러올 수 없어요", "Challenges are temporarily unavailable")}
          detail={challengesResource.error}
          onRetry={challengesResource.reload}
          actions={
              <Link href="/studio" className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
                <PenLine size={15} aria-hidden />
                {bt("웹툰 그리기", "Draw a webtoon")}
              </Link>
          }
        />
      ) : challengesResource.status !== "ready" ? (
        <ChallengeListSkeleton />
      ) : challenges.length === 0 ? (
        <ShowcaseEmptyState
          scene="calendar"
          title={bt("진행 중인 챌린지가 없어요.", "No ongoing challenges.")}
          action={
            <Link href="/studio" className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-1.5" })}>
              <PenLine size={15} aria-hidden />
              {bt("자유 주제로 그리기", "Draw a free theme")}
            </Link>
          }
        />
      ) : (
        <>
          <PageExtra><ChallengeArenaVisualHud challenges={challenges} /></PageExtra>
          {searchShown ? (
            <div className="relative mb-4 w-full sm:w-72">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <QueryInput
                ref={searchRef}
                type="search"
                data-testid="challenge-theme-search"
                aria-label={bt("챌린지 제목·주제 검색", "Search challenge title or theme")}
                value={themeQuery}
                onChange={(event) => updateThemeQuery(event.target.value)}
                placeholder={bt("챌린지 제목·주제 검색", "Search challenge title or theme")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </div>
          ) : null}

          {filteredChallenges.length === 0 ? (
            <SceneEmpty scene="seek" text={bt("검색어와 일치하는 챌린지가 없어요.", "No challenges match your search.")}>
              <button
                type="button"
                data-testid="challenge-search-reset"
                onClick={() => updateThemeQuery("")}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11" })}
              >
                {bt("검색 초기화", "Reset search")}
              </button>
            </SceneEmpty>
          ) : (
            <>
              {ongoing.length === 0 ? (
                <div role="status" className="rounded-2xl border border-line bg-panel/50 p-5 text-sm text-fg-2 [word-break:keep-all]">
                  {bt("지금 진행 중인 챌린지가 없어요. 아래 지난 챌린지를 둘러보세요.", "No challenge is running right now. Browse past challenges below.")}
                </div>
              ) : (
                <>
                  <ShowcaseRail
                    label={bt("진행 중인 챌린지", "Ongoing challenges")}
                    items={primaryOngoing}
                    itemKey={(challenge) => challenge.id}
                    itemClassName={CHALLENGE_RAIL_ITEM}
                    gridClassName={CHALLENGE_RAIL_GRID}
                    renderItem={(challenge) => (
                      <ChallengeCard
                        challenge={challenge}
                        active={selected?.id === challenge.id}
                        onSelect={() => select(challenge)}
                      />
                    )}
                  />
                  {overflowOngoing.length > 0 ? (
                    <ChallengeDisclosure
                      testId="challenge-ongoing-more-disclosure"
                      title={bt("진행 중인 챌린지 더 보기", "More ongoing challenges")}
                      badge={overflowOngoing.length}
                      initialOpen={overflowHasSelected}
                    >
                      <ShowcaseRail
                        label={bt("진행 중인 챌린지 더 보기", "More ongoing challenges")}
                        items={overflowOngoing}
                        itemKey={(challenge) => challenge.id}
                        itemClassName={CHALLENGE_RAIL_ITEM}
                        gridClassName={CHALLENGE_RAIL_GRID}
                        renderItem={(challenge) => (
                          <ChallengeCard
                            challenge={challenge}
                            active={selected?.id === challenge.id}
                            onSelect={() => select(challenge)}
                          />
                        )}
                      />
                    </ChallengeDisclosure>
                  ) : null}
                </>
              )}

              {selected ? (
                <section className="mt-8" aria-labelledby="challenge-entries-title">
                  <div className="mb-4 flex flex-wrap items-center gap-3">
                    <h2 id="challenge-entries-title" className="flex items-center gap-1.5 text-base font-bold text-fg">
                      <Trophy size={16} aria-hidden className="text-accent" />
                      {selected.title} {bt("참여작", "entries")}
                      <CountUp
                        key={`${selected.id}:${selected.entries}`}
                        value={selected.entries}
                        duration={0.7}
                        separator={selected.entries >= 1000}
                        className="numeral text-sm text-fg-3"
                      />
                    </h2>
                    <DdayChip endsAt={selected.endsAt} />
                    <ChallengePeriodLine challenge={selected} />
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      <SharePageButton
                        path={showcaseChallengeHref(selected.slug)}
                        text={selected.title}
                        description={selected.theme || undefined}
                        label={bt("챌린지 공유", "Share challenge")}
                        actionLabel={bt("챌린지 보기", "View the challenge")}
                        className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
                      />
                    </span>
                  </div>
                  {selected.theme ? (
                    <p className="m-0 mb-4 max-w-[60ch] line-clamp-2 text-pretty text-sm text-fg-2 [word-break:keep-all]">{selected.theme}</p>
                  ) : null}
                  {selected.state !== "ended" ? (
                    <ChallengeDisclosure
                      testId="challenge-spark-disclosure"
                      title={bt("3·4컷 콘티 아이디어 뽑기", "Spin 3- or 4-cut story spark")}
                      badge={bt("3·4컷", "3–4 cuts")}
                      className="mb-5"
                    >
                      <div ref={sparkContainerRef}>
                        <ChallengeSparkRemixBar
                          challenge={selected}
                          onSendToFreshIdeas={handleSparkToFreshIdeas}
                        />
                      </div>
                    </ChallengeDisclosure>
                  ) : null}
                  <ChallengeEntries challenge={selected} />
                </section>
              ) : null}

              {ended.length > 0 ? (
                <section className="mt-10" aria-labelledby="challenge-past-title">
                  <ChallengeDisclosure
                    key={ongoing.length === 0 ? "past-open" : "past-closed"}
                    testId="challenge-past-disclosure"
                    title={bt("지난 챌린지", "Past challenges")}
                    titleId="challenge-past-title"
                    badge={ended.length}
                    initialOpen={ongoing.length === 0}
                  >
                    <ShowcaseRail
                      label={bt("지난 챌린지", "Past challenges")}
                      items={ended}
                      itemKey={(challenge) => challenge.id}
                      itemClassName={CHALLENGE_RAIL_ITEM}
                      gridClassName={CHALLENGE_RAIL_GRID}
                      renderItem={(challenge) => (
                        <ChallengeCard
                          challenge={challenge}
                          active={selected?.id === challenge.id}
                          onSelect={() => select(challenge)}
                        />
                      )}
                    />
                  </ChallengeDisclosure>
                </section>
              ) : null}
            </>
          )}
        </>
      )}
    </Container>
  );
}
