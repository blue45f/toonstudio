// 창작 챌린지 — 진행 중 주제 카드(D-day) + 챌린지별 참여작 그리드 + 참여 3단계 안내.
import { ArrowLeft, CalendarClock, ChevronDown, FileSpreadsheet, LayoutGrid, Lightbulb, PenLine, Search, Share2, Trophy, Users } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";

import { buildChallengesScheduleCsv } from "./challenges/challenge-schedule-csv";
import { ChallengeArenaVisualHud } from "./challenges/ChallengeArenaVisualHud";
import { CreateChallengesAudioVisualHero } from "./challenges/CreateChallengesAudioVisualHero";
import { WorkGridSkeleton } from "./creator-community-ui";
import { buildStudioHref } from "./creator-studio-links";
import { ChallengeSparkRemixBar } from "./editorial-remix/pacing/ChallengeSparkRemixBar";
import { StudioPageIntro } from "./page-intro/StudioPageIntro";
import {
  buildThreeCutStoryboardSeedPacket,
  deconstructFreshIdeasThesis,
  generateFiveOrthogonalLenses,
  ingestFreshIdeasSources,
  stagePendingStudioScriptSeed,
  type SparkToFreshIdeasHandoffPacket,
  type StoryboardCutCountOption,
} from "./public/editorial-remix-bridges";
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
import { Container } from "@/shared/components/section";
import { SharePageButton } from "@/shared/components/share-page-button";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn, formatCount } from "@/shared/lib/utils";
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
const ONGOING_CARD_LIMIT = 4;
const CHALLENGE_RAIL_ITEM = "w-[78%] min-[480px]:w-[46%]";
const CHALLENGE_RAIL_GRID = "sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-4";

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
    <span className="mt-1.5 inline-flex items-center gap-1 text-xs text-fg-3">
      <CalendarClock size={11} aria-hidden />
      {bt("기간", "Period")} {label}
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
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className={cn(
        "group relative flex h-full min-h-11 w-full flex-col rounded-2xl border p-4 text-left transition-[background-color,border-color,transform] duration-150 enabled:active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:transform-none",
        active
          ? "border-accent bg-accent-soft/55"
          : "border-line bg-card/70 hover:border-accent/45 hover:bg-panel/60",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
          <Trophy size={12} aria-hidden />
          {challenge.state === "ended" ? bt("지난 챌린지", "Past challenge") : bt("주간 챌린지", "Weekly challenge")}
        </span>
        <DdayChip endsAt={challenge.endsAt} />
      </div>
      <h3 className="mt-2 text-lg font-bold leading-tight text-fg [word-break:keep-all] transition-colors group-hover:text-accent">{challenge.title}</h3>
      <span className="mt-1.5 line-clamp-2 block break-keep text-sm leading-relaxed text-fg-2">{challenge.theme}</span>
      <ChallengePeriodLine challenge={challenge} />
      <span className="mt-auto inline-flex items-center gap-1 pt-3 text-xs text-fg-2">
        <Users size={12} aria-hidden />
        {bt("참여작", "Entries")} <span className="numeral font-semibold tabular-nums">{formatCount(challenge.entries)}</span>
      </span>
      {active ? <span className="sr-only">{bt("선택됨", "Selected")}</span> : null}
    </button>
  );
}

function ChallengeListSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: ONGOING_CARD_LIMIT }, (_, index) => (
        <div key={index} className="rounded-2xl border border-line bg-panel/30 p-4">
          <span className="skeleton block h-4 w-1/2" />
          <span className="skeleton mt-3 block h-6 w-3/4" />
          <span className="skeleton mt-2 block h-3 w-full" />
          <span className="skeleton mt-3 block h-3 w-1/3" />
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

function JoinFromStudioLink({
  challenge,
  onBeforeJoin,
}: {
  challenge: ChallengeSummary;
  onBeforeJoin?: () => void;
}) {
  const bt = useBilingual("CreateChallengesPage");
  return (
    <Link
      href={buildStudioHref({ challengeId: challenge.id })}
      data-no-sfx
      onClick={onBeforeJoin}
      className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })}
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
        icon={PenLine}
        title={bt("아직 참여작이 없어요.", "No entries yet.")}
        description={bt("첫 번째 참여자가 되어 보세요. 스튜디오에서 만든 작품은 챌린지에 자동으로 연결돼요.", "Be the first to join. Works made from the Studio are linked to the challenge automatically.")}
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
    <Container size="wide" className="py-10">
      <Link
        href={SHOWCASE_HOME_PATH}
        className="mb-5 inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-2 transition-colors hover:text-fg"
      >
        <ArrowLeft size={15} aria-hidden />
        {bt("창작 갤러리", "Creator gallery")}
      </Link>

      <header className="mb-5 rounded-2xl border border-line bg-panel/50 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="block text-xs font-semibold text-accent">
              {bt("주간 창작 주제", "Weekly theme")}
            </span>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-fg sm:text-3xl">
              {bt("창작 챌린지", "Creator challenges")}
            </h1>
            <StudioPageIntro motif="cards" className="mt-1" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {challenges.length > 0 ? (
              <button
                type="button"
                data-testid="challenges-export-csv"
                onClick={handleExportCsv}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <FileSpreadsheet size={14} aria-hidden />
                {bt("챌린지 일정 CSV", "Schedule CSV")}
              </button>
            ) : null}
            <Link href={SHOWCASE_HOME_PATH} className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}>
              <LayoutGrid size={14} aria-hidden />
              {bt("갤러리에서 작품 보기", "Browse the gallery")}
            </Link>
          </div>
        </div>
      </header>

      <CreateChallengesAudioVisualHero
        ongoingCount={ongoing.length}
        totalEntries={challenges.reduce((sum, item) => sum + Math.max(0, item.entries), 0)}
        activeChallengeTitle={selected?.title ?? null}
      />

      <ShowcaseStepStrip label={bt("챌린지 참여 방법", "How to join a challenge")} steps={steps} className="mb-8" />

      {challengesResource.status === "error" ? (
        <ShowcaseUnavailableState
          title={bt("챌린지를 잠시 불러올 수 없어요", "Challenges are temporarily unavailable")}
          detail={challengesResource.error}
          onRetry={challengesResource.reload}
          actions={
            <>
              <Link href="/studio" className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
                <PenLine size={15} aria-hidden />
                {bt("웹툰 그리기", "Draw a webtoon")}
              </Link>
              <Link href={SHOWCASE_HOME_PATH} className={buttonClass({ size: "md", variant: "outline", className: "min-h-11 gap-1.5" })}>
                <LayoutGrid size={15} aria-hidden />
                {bt("창작 갤러리", "Creator gallery")}
              </Link>
            </>
          }
        />
      ) : challengesResource.status !== "ready" ? (
        <ChallengeListSkeleton />
      ) : challenges.length === 0 ? (
        <ShowcaseEmptyState
          icon={Trophy}
          title={bt("진행 중인 챌린지가 없어요.", "No ongoing challenges.")}
          description={bt("새 주간 챌린지가 곧 열려요. 그동안 자유 주제로 작품을 만들어 갤러리에 공개해 보세요.", "A new weekly challenge opens soon. Meanwhile, publish a free-theme work to the gallery.")}
          action={
            <Link href="/studio" className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-1.5" })}>
              <PenLine size={15} aria-hidden />
              {bt("자유 주제로 그리기", "Draw a free theme")}
            </Link>
          }
        />
      ) : (
        <>
          <ChallengeArenaVisualHud challenges={challenges} />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-full sm:w-72">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                data-testid="challenge-theme-search"
                aria-label={bt("챌린지 제목·주제 검색", "Search challenge title or theme")}
                value={themeQuery}
                onChange={(event) => updateThemeQuery(event.target.value)}
                placeholder={bt("챌린지 제목·주제 검색", "Search challenge title or theme")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-8 pr-3 text-xs text-fg placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </div>
          </div>

          {filteredChallenges.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-panel/40 p-8 text-center">
              <div className="text-sm font-bold text-fg">
                {bt("검색어와 일치하는 챌린지가 없어요.", "No challenges match your search.")}
              </div>
              <button
                type="button"
                data-testid="challenge-search-reset"
                onClick={() => updateThemeQuery("")}
                className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11" })}
              >
                {bt("검색 초기화", "Reset search")}
              </button>
            </div>
          ) : (
            <>
              {ongoing.length === 0 ? (
                <div role="status" className="rounded-2xl border border-line bg-panel/50 p-5 text-sm text-fg-2 [word-break:keep-all]">
                  {bt("지금 진행 중인 챌린지가 없어요. 아래 지난 챌린지를 둘러보세요.", "No challenge is running right now. Browse past challenges below.")}
                </div>
              ) : (
              <ShowcaseRail
                label={bt("진행 중인 챌린지", "Ongoing challenges")}
                items={ongoing}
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
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      <SharePageButton
                        path={showcaseChallengeHref(selected.slug)}
                        text={selected.title}
                        description={selected.theme || undefined}
                        label={bt("챌린지 공유", "Share challenge")}
                        actionLabel={bt("챌린지 보기", "View the challenge")}
                        className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
                      />
                      {selected.state === "ended" ? null : (
                        <JoinFromStudioLink
                          challenge={selected}
                          onBeforeJoin={() => handleBeforeJoinFromStudio(selected)}
                        />
                      )}
                    </span>
                  </div>
                  {selected.theme ? (
                    <details className="group mb-4 rounded-xl border border-line bg-card/50 px-3.5 py-1">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                        <span>{bt("선택한 챌린지 주제 설명 보기", "Selected challenge theme details")}</span>
                        <ChevronDown size={15} aria-hidden className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                      </summary>
                      <p className="m-0 border-t border-line/70 py-2.5 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                        {selected.theme}
                      </p>
                    </details>
                  ) : null}
                  {selected.state !== "ended" ? (
                    <div ref={sparkContainerRef}>
                      <ChallengeSparkRemixBar
                        challenge={selected}
                        onSendToFreshIdeas={handleSparkToFreshIdeas}
                      />
                    </div>
                  ) : null}
                  <ChallengeEntries challenge={selected} />
                </section>
              ) : null}

              {ended.length > 0 ? (
                <section className="mt-10" aria-labelledby="challenge-past-title">
                  <details
                    open={ongoing.length === 0}
                    className="group rounded-2xl border border-line bg-panel/40 px-4 py-1"
                  >
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <h2 id="challenge-past-title" className="inline-flex items-center gap-2 text-sm font-bold text-fg-2">
                        <span>{bt("지난 챌린지", "Past challenges")}</span>
                        <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
                          {ended.length}
                        </span>
                      </h2>
                      <ChevronDown size={15} aria-hidden className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <div className="border-t border-line/70 py-4">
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
                    </div>
                  </details>
                </section>
              ) : null}
            </>
          )}
        </>
      )}
    </Container>
  );
}
