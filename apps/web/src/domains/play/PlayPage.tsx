import { PlayComicGuide } from "./PlayComicGuide";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { comicCast } from "@/shared/components/comic/comic-cast";
import type { ComicCastId } from "@/shared/components/comic/comic-cast";
import { ArrowLeft, ArrowRight, BookOpen, Camera, Check, ChevronDown, Clock3, Download, Film, Heart, Info, Link2, Music2, PenTool, Search, Shuffle, Smile, Trophy, X } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { findGame, PLAY_GAMES } from "./game-registry";
import { freshSeed, koreaDay, promptFor, randomFrom, safeSeed } from "./lab/creative-core";
import { PlayArtwork } from "./lab/PlayArtwork";
import { buildPlayCatalogCsv, downloadPlayCatalogCsv } from "./play-catalog-csv";
import { playStatusText } from "./play-status-i18n";
import { PlayGameBoundary } from "./lab/PlayGameBoundary";
import { recordVisit, usePlayJournal } from "./lab/play-storage";
import "./play-lab.css";

import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  FLOW_CLARITY_BGM_7,
  FLOW_SIMPLICITY_VIDEO_CLIPS_10,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { Container } from "@/shared/components/section";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { claimMembershipActivity } from "@/platform/membership-wallet-client";
import { SharePageButton } from "@/shared/components/share-page-button";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { copyText } from "@/shared/lib/copy-text";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { toast } from "@/shared/lib/toast-store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const FILTERS = [["all", "전체"], ["draw", "드로잉"], ["story", "스토리"], ["sense", "색감"], ["arcade", "아케이드"], ["favorites", "즐겨찾기"]] as const;
const PLAY_REEL_CLIP = FLOW_SIMPLICITY_VIDEO_CLIPS_10[2];
const PLAY_BGM_TRACK = FLOW_CLARITY_BGM_7[2];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const PLAY_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const THUMB_OUTLINE_CLASS =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";

export function PlayPage() {
  const [params, setParams] = useSearchParams();
  const bt = useBilingual("PlayPage");
  const lang: "ko" | "en" = bt("ko", "en") === "en" ? "en" : "ko";
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroBgmOpen, setHeroBgmOpen] = useState(false);
  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);
  const cast = comicCast(params.get("cast")).id;
  const changeCast = (id: ComicCastId) => { const next = new URLSearchParams(params); next.set("cast", id); setParams(next, { replace: true }); };
  const activeId = params.get("game") ?? undefined; const active = findGame(activeId);
  const activeRewardKey = active
    ? `${active.id}:${safeSeed(params.get("seed"))}:${(params.get("idea") ?? "").slice(0, 30)}`
    : "";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const didMountRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearchRef = useRef(false);
  const { journal, toggleFavorite, warning } = usePlayJournal();
  const [today, setToday] = useState(koreaDay);
  const urlQuery = (params.get("q") ?? "").slice(0, 80);
  const urlTab = FILTERS.some(([id]) => id === params.get("tab")) ? params.get("tab")! : "all";
  const [query, setQuery] = useState(urlQuery);
  const [tab, setTab] = useState<string>(urlTab);
  // 분류와 검색은 머리의 더보기에서 찾기를 골라야 펼친다. 조건이 걸린 주소로 오면 처음부터 열어 둔다.
  const [finderOpen, setFinderOpen] = useState(urlQuery !== "" || urlTab !== "all");
  useEffect(() => { setQuery(urlQuery); }, [urlQuery]);
  useEffect(() => { setTab(urlTab); }, [urlTab]);
  const daily = promptFor(today);
  useEffect(() => { const id = window.setInterval(() => setToday(koreaDay()), 60000); return () => clearInterval(id); }, []);
  useDocumentTitle(active ? `${active.label} · 놀이터 · ToonStudio` : "창작 놀이터 · ToonStudio");
  useEffect(() => {
    if (didMountRef.current) {
      headingRef.current?.focus();
    } else {
      didMountRef.current = true;
    }
    if (activeId && findGame(activeId)) recordVisit(activeId);
  }, [activeId]);
  useEffect(() => {
    if (!active || !activeRewardKey) return;
    const sourceRef = typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `play-${active.id}-${Date.now()}`;
    const timer = window.setTimeout(() => {
      void claimMembershipActivity(
        "playground.used",
        sourceRef,
        { gameId: active.id },
      ).catch(() => undefined);
    }, 20_000);
    return () => window.clearTimeout(timer);
  }, [active, activeRewardKey]);
  const changeFilter = (key: string, value: string) => {
    if (key === "tab") setTab(FILTERS.some(([id]) => id === value) ? value : "all");
    if (key === "q") setQuery(value.slice(0, 80));
    const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true });
  };
  const handleFilterChipKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) {
      return;
    }
    const group = event.currentTarget.parentElement;
    if (!group) return;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(event.currentTarget);
    if (currentIndex === -1) return;
    event.preventDefault();
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = buttons.length - 1;
    }
    buttons[nextIndex]?.focus();
  };
  // 조건이 걸려 있으면 찾기 칸을 숨기지 않는다.
  const filterOn = tab !== "all" || query !== "";
  const finderShown = finderOpen || filterOn;
  useEffect(() => {
    if (!finderShown || !focusSearchRef.current) return;
    focusSearchRef.current = false;
    searchRef.current?.focus();
  }, [finderShown]);
  const toggleFinder = () => {
    focusSearchRef.current = !finderShown;
    setFinderOpen(!finderShown);
  };
  const openGame = (id: string, seed?: string) => {
    const next = new URLSearchParams(params); next.set("game", id); next.delete("seed"); next.delete("idea");
    if (seed) next.set("seed", seed); setParams(next);
  };
  const exitGame = () => { const next = new URLSearchParams(params); next.delete("game"); next.delete("seed"); next.delete("idea"); setParams(next); };
  const filtered = PLAY_GAMES.filter((game) => {
    const matchesTab = tab === "all" || (tab === "favorites" ? journal.favorites.includes(game.id) : (game.collection ?? "arcade") === tab);
    return matchesTab && `${game.label} ${game.tagline} ${game.category}`.toLocaleLowerCase("ko-KR").includes(query.trim().toLocaleLowerCase("ko-KR"));
  });
  const favoriteCount = journal.favorites.filter((id) => findGame(id)).length;
  const todayResults = journal.results.filter((result) => result.day === today);
  const dailyDone = todayResults.some((result) => result.game === "sketch-sprint" && result.label === daily[0]);
  const drawGameCount = filtered.filter((game) => game.collection === "draw").length;
  const storyGameCount = filtered.filter((game) => game.collection === "story").length;
  const senseGameCount = filtered.filter((game) => game.collection === "sense").length;
  const arcadeGameCount = filtered.filter((game) => (game.collection ?? "arcade") === "arcade").length;

  const handleCopyPlayUrl = async () => {
    const suffix = params.toString();
    const ok = await copyText(`${window.location.origin}/play${suffix ? `?${suffix}` : ""}`);
    if (ok) toast(bt("주소를 복사했어요", "Link copied"), { tone: "success" });
    else toast(bt("주소 표시줄에서 복사하세요", "Copy it from the address bar"), { tone: "error" });
  };

  const handleExportPlayCsv = () => {
    const csv = buildPlayCatalogCsv(filtered, journal.favorites, todayResults.length, journal.results.length);
    downloadPlayCatalogCsv("toonstudio-play-catalog.csv", csv);
  };

  if (active) {
    const { Component: Game } = active;
    return <Container data-testid="play-page-root" data-ui-experience={experienceLevel} className="play-page play-active [word-break:keep-all]">
      <div className="play-active-navigation"><button type="button" className="play-back min-h-11 px-2" style={{ minHeight: "44px" }} onClick={exitGame}><ArrowLeft size={17} />놀이터</button><Link href="/studio" className="play-text-link min-h-11 inline-flex items-center px-2" style={{ minHeight: "44px" }}>전문 작업실 ↗</Link></div>
      <header className="play-game-heading"><div><h1 ref={headingRef} tabIndex={-1}><active.Icon className="h-7 w-7" />{active.label}</h1><p>{active.tagline}</p></div>
        <button type="button" className="play-button min-h-11" aria-pressed={journal.favorites.includes(active.id)} onClick={() => toggleFavorite(active.id)}><Heart size={16} fill={journal.favorites.includes(active.id) ? "currentColor" : "none"} />즐겨찾기</button>
      </header>
      {warning && <p className="play-warning" role="status">{warning}</p>}
      <PlayComicGuide key={active.id} cast={cast} onChange={changeCast} game={active.id} />
      <PlayGameBoundary key={`${active.id}:${safeSeed(params.get("seed"))}:${(params.get("idea") ?? "").slice(0, 30)}`} onExit={exitGame}>
        <Suspense fallback={<div className="play-loading" role="status"><div /><div /><p>창작 도구를 준비하고 있어요…</p></div>}><Game onExit={exitGame} seed={safeSeed(params.get("seed"))} /></Suspense>
      </PlayGameBoundary>
    </Container>;
  }
  return <Container data-testid="play-page-root" data-ui-experience={experienceLevel} className="play-page [word-break:keep-all]">
    {activeId && <div className="play-warning" role="status">{playStatusText("play.status.page.contentNotFound", "선택한 콘텐츠를 찾지 못했어요. 아래에서 다른 창작 도구를 골라 주세요.")}</div>}
    <SceneHead
      scene="arcade"
      size="strip"
      title={bt("놀이", "Play")}
      titleId="play-title"
      action={{ label: dailyDone ? bt("다시 그리기", "Draw again") : bt("시작", "Start"), icon: dailyDone ? Check : ArrowRight, onSelect: () => openGame("sketch-sprint", today) }}
      moreLabel={bt("더보기", "More")}
      more={[
        { id: "play-find", label: bt("놀이 찾기", "Find a game"), icon: Search, active: finderShown, disabled: filterOn, opensPanel: !finderShown, onSelect: toggleFinder },
        { id: "play-random", label: bt("하나 골라 주세요", "Pick one for me"), icon: Shuffle, disabled: !filtered.length, onSelect: () => openGame(filtered[Math.floor(randomFrom(freshSeed())() * filtered.length)].id) },
        { id: "play-copy", label: bt("주소 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyPlayUrl() },
        { id: "play-csv", label: bt("콘텐츠·기록 요약 CSV", "Games and records CSV"), icon: Download, onSelect: handleExportPlayCsv },
        { id: "play-studio", label: bt("드로잉 스튜디오 열기", "Open the drawing studio"), icon: PenTool, to: "/studio" },
        { id: "play-learn", label: bt("배우며 이어가기", "Keep learning"), icon: BookOpen, to: "/learn" },
      ]}
    >
      <p className="play-today"><span>{bt("오늘", "Today")}</span> <strong>{daily[0]}</strong></p>
    </SceneHead>
    {journal.recent.some((id) => findGame(id)) && <nav className="play-recent" aria-label="최근 즐긴 콘텐츠"><span>다시 이어서</span><div role="group" aria-label="최근 즐긴 콘텐츠 바로가기" className="flex flex-wrap items-center gap-2">{journal.recent.filter((id) => findGame(id)).slice(0, 4).map((id) => <button type="button" key={id} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium leading-snug break-keep [overflow-wrap:anywhere] text-fg transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" style={{ minHeight: "44px" }} onClick={() => openGame(id)}><span className="break-keep [overflow-wrap:anywhere]">{findGame(id)!.label}</span><ArrowRight size={13} aria-hidden /></button>)}</div></nav>}
    <section id="play-library" className="play-library" aria-labelledby="play-library-heading">
      <h2 id="play-library-heading" className="sr-only">{bt("놀이 고르기", "Choose a game")}</h2>
      <div id="play-finder" className="play-filter-row" hidden={!finderShown}>
        <div
          className="play-filter-tabs"
          style={{ gap: "8px" }}
          role="group"
          aria-label="콘텐츠 분류"
          data-testid="play-filter-tabs"
        >
          {FILTERS.map(([id, label]) => (
            <button
              className="play-chip min-h-11 min-w-11 max-w-full scroll-my-24 px-3 py-2 text-xs font-semibold leading-snug break-keep [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              style={{ minHeight: "44px", minWidth: "44px" }}
              type="button"
              key={id}
              data-testid={`play-filter-chip-${id}`}
              data-state={tab === id ? "active" : "inactive"}
              aria-pressed={tab === id}
              onClick={() => changeFilter("tab", id === "all" ? "" : id)}
              onKeyDown={handleFilterChipKeyDown}
            >
              <span className="break-keep [overflow-wrap:anywhere]">{label}</span>
              {id === "all" && <span aria-hidden="true" className="tabular-nums">{PLAY_GAMES.length}</span>}
            </button>
          ))}
        </div>
        <label
          className="play-search min-h-11 scroll-my-24 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
          style={{ minHeight: "44px" }}
        >
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">놀이터 콘텐츠 검색</span>
          <input
            ref={searchRef}
            type="search"
            className="min-h-11 min-w-0 flex-1 scroll-my-24"
            style={{ minHeight: "44px" }}
            value={query}
            maxLength={80}
            placeholder="드로잉, 콘티, 퀴즈 검색"
            onChange={(event) => changeFilter("q", event.target.value)}
          />
          {query ? (
            <button
              type="button"
              data-testid="play-search-clear"
              aria-label="검색어 지우기"
              onClick={() => changeFilter("q", "")}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </label>
      </div>
      {warning && <p className="play-warning" role="status">{warning}</p>}
      <span className="sr-only" role="status">{filtered.length}개 콘텐츠</span>
      <ul className="play-card-grid">{filtered.map((game, index) => <li key={game.id} {...introItemProps(index)}><article className="play-content-card">
        <button type="button" className="play-card-open min-h-11" onClick={() => openGame(game.id)}><div className={`play-card-art ${THUMB_OUTLINE_CLASS}`}><PlayArtwork kind={game.id} /></div><div className="play-card-body"><h3 className="[word-break:keep-all]">{game.label}</h3><span className="sr-only">{game.category}. {game.tagline} {game.localOnly ? "서버 호출 없는 창작 · 결과물/기록 보관" : game.usesCamera ? "카메라·음성 선택 사용 · 버튼 지원" : "웹툰 카탈로그 기반 미니게임"}</span><span className="play-card-time tabular-nums"><Clock3 size={13} aria-hidden="true" />{game.duration ?? "3–5분"}{game.usesCamera ? <Camera size={13} aria-label="카메라·음성 선택 사용" /> : null}</span></div></button>
        {journal.favorites.includes(game.id) ? <span className="play-card-favorite"><Heart size={16} fill="currentColor" aria-hidden="true" /><span className="sr-only">즐겨찾기함</span></span> : null}
      </article></li>)}</ul>
      {!filtered.length && <div className="play-empty [word-break:keep-all]"><Search size={28} /><h3>{tab === "favorites" ? playStatusText("play.status.page.favoritesEmpty", "좋아하는 콘텐츠를 모아 보세요.") : playStatusText("play.status.page.searchEmpty", "검색한 콘텐츠가 없어요.")}</h3><p>{tab === "favorites" ? bt("놀이를 열고 즐겨찾기를 누르면 여기에 모여요.", "Open a game and tap Favorite to keep it here.") : "다른 검색어나 분류로 새 놀이를 찾아 보세요."}</p><button type="button" className="play-button min-h-11" onClick={() => { setTab("all"); setQuery(""); const next = new URLSearchParams(params); next.delete("tab"); next.delete("q"); next.delete("game"); setParams(next, { replace: true }); }}>전체 콘텐츠 보기</button></div>}
    </section>
    <div className="play-folds">
      <SiteDisclosure title={bt("1분 워밍업", "One-minute warm-up")} icon={Clock3} badge={<span className="tabular-nums">3</span>}>
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="창작 워밍업 추천 코스" data-testid="play-beginner-course">
        {[
          { id: "sketch-sprint", step: "손풀기", title: "60초 드로잉 스프린트", desc: "오늘의 제시어를 60초 안에 가볍게 스케치" },
          { id: "quiz", step: "스토리 감각", title: "웹툰 세계관·장르 퀴즈", desc: "인기 작품의 클리셰와 연출 포인트를 퀴즈로 점검" },
          { id: "rps", step: "캐릭터 교감", title: "3D 캐릭터 가위바위보", desc: "실시간 3D 캐릭터 표정·모션 반응과 함께 대결" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => openGame(item.id, item.id === "sketch-sprint" ? today : undefined)}
            className="flex min-h-11 flex-col items-start rounded-xl bg-raised/65 p-3 text-left [word-break:keep-all] transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="text-xs font-semibold text-fg-3">{item.step}</span>
            <strong className="mt-1 flex items-center gap-1 text-xs font-bold text-fg break-keep [overflow-wrap:anywhere]">
              {item.title} <ArrowRight size={13} aria-hidden />
            </strong>
            <span className="mt-1 text-xs leading-relaxed text-fg-3 break-keep [overflow-wrap:anywhere]">{item.desc}</span>
          </button>
        ))}
        </div>
      </SiteDisclosure>
      <SiteDisclosure title={bt("함께할 캐릭터", "Play with")} icon={Smile} defaultOpen={params.has("cast")}>
        <PlayComicGuide cast={cast} onChange={changeCast} />
      </SiteDisclosure>
      <SiteDisclosure title={bt("오늘과 내 기록", "Today and my records")} icon={Trophy} badge={<span className="tabular-nums">{todayResults.length}</span>}>
        <p className="m-0 text-sm text-fg-2"><time dateTime={today} className="tabular-nums">{today.replaceAll("-", ".")}</time> · 한국 표준시 · {daily[1]}</p>
        <div className="play-journal-counts tabular-nums"><div><strong className="tabular-nums">{todayResults.length}</strong><span>오늘 완료</span></div><div><strong className="tabular-nums">{journal.results.length}</strong><span>완료 기록 · 최근 100개</span></div><div><strong className="tabular-nums">{favoriteCount}</strong><span>즐겨찾기</span></div></div>
        <p className="m-0 text-sm text-fg-2">이 브라우저에만 보관되는 나의 기록이에요.</p>
      </SiteDisclosure>
      <SiteDisclosure title={bt("이용 안내", "Good to know")} icon={Info}>
        <div className="grid gap-2 text-sm text-fg-2"><p>{playStatusText("play.status.page.footerLoadingNote", "새 창작 콘텐츠는 로딩 후 서버·AI API 호출 없이 실행돼요. 첫 방문과 아직 열지 않은 도구의 로딩에는 인터넷이 필요해요. 브라우저 데이터 삭제 시 로컬 초안과 기록도 사라지므로 결과 파일을 보관해 주세요.")}</p><p>웹툰 미니게임은 공개 카탈로그 메타데이터(성인 제외·추정 지표 ≈ 표기)와 자체 안내 일러스트를 사용해요.</p></div>
        <SharePageButton path="/play" text="ToonStudio 창작 놀이터 — 드로잉·색감·스토리 실험" label="놀이터 공유" />
      </SiteDisclosure>
    </div>
    <details
      data-testid="play-telemetry-disclosure"
      className="group/play-telemetry mt-4 rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
      open={telemetryOpen}
      onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span>{bt("창작 놀이터 분포 · 오디오 요약", "Play library split & audio summary")}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/play-telemetry:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="border-t border-line/70 pb-3 pt-2" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
        <SurfaceTelemetryAudioHud
          testId="play-library-telemetry-hud"
          audioButtonTestId="play-library-audio-btn"
          active={telemetryOpen}
          title={bt("창작 놀이터 분야 분포", "Play library category split")}
          summaryBadge={bt(`표시 ${filtered.length}종 · 오늘 완료 ${todayResults.length}건`, `${filtered.length} shown · ${todayResults.length} done today`)}
          locale={lang}
          segments={[
            { id: "draw", label: bt("드로잉", "Drawing"), value: drawGameCount, unit: lang === "ko" ? "종" : undefined, tone: "accent" },
            { id: "story", label: bt("스토리", "Story"), value: storyGameCount, unit: lang === "ko" ? "종" : undefined, tone: "cool" },
            { id: "sense", label: bt("색감", "Color"), value: senseGameCount, unit: lang === "ko" ? "종" : undefined, tone: "good" },
            { id: "arcade", label: bt("아케이드", "Arcade"), value: arcadeGameCount, unit: lang === "ko" ? "종" : undefined, tone: "warn" },
          ]}
        />
      </div>
    </details>
    <div className="mt-5">
      <AtelierPageVisualHero
        testId="hero-play"
        imageSrc={ATELIER_CLARITY_PAGE_HEROES_24["interactive-play-arcade"].src}
        imageAlt={bt("로그인 없이 브라우저에서 바로 즐기는 창작 놀이터 일러스트", "Creative playground illustration running directly in the browser without sign-in")}
        eyebrow={bt("창작 놀이터", "Creative playground")}
        title={bt("가볍게 여는 창작 놀이터", "Open the creative playground")}
        subtitle={bt("로그인 없이 브라우저에서 바로 창작 놀이를 즐겨요.", "Try creative mini-games directly in your browser without signing in.")}
        chips={[
          { label: bt("콘텐츠", "Games"), value: bt(`${PLAY_GAMES.length}종`, `${PLAY_GAMES.length}`) },
          { label: bt("오늘 완료", "Done today"), value: bt(`${todayResults.length}건`, `${todayResults.length}`) },
          { label: bt("즐겨찾기", "Favorites"), value: bt(`${favoriteCount}개`, `${favoriteCount}`) },
        ]}
        disclosureLabel={bt("이용 안내 · 작업 연결", "Usage guide · Studio handoff")}
        disclosureCount={5}
      >
        <p className="m-0 [word-break:keep-all]">{bt("로그인 없이 · 이 브라우저에서 바로 실행해요.", "Runs directly in this browser with no sign-in required.")}</p>
        <p className="m-0 [word-break:keep-all]">{bt("창작 근육을 깨우는 작은 실험부터, 가볍게 즐기는 웹툰 게임까지 한곳에 모았어요.", "From quick drawing warm-ups to light webtoon mini-games in one place.")}</p>
        <p className="m-0 [word-break:keep-all]">{bt("스케치는 PNG·SVG, 팔레트는 CSS, 콘티는 수정 가능한 파일로 저장하고 전문 스튜디오로 이어가요.", "Save sketches as PNG/SVG, palettes as CSS, and storyboards as editable files to continue in Studio.")}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            data-testid="play-hero-video-toggle"
            aria-pressed={heroVideoOpen}
            onClick={() => setHeroVideoOpen((open) => !open)}
            className={`${PLAY_MEDIA_BTN_CLASS} ${heroVideoOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
          >
            <Film size={14} aria-hidden="true" />
            <span>{bt(`${PLAY_REEL_CLIP.titleKo} (${PLAY_REEL_CLIP.durationLabel})`, `${PLAY_REEL_CLIP.titleEn} (${PLAY_REEL_CLIP.durationLabel})`)}</span>
          </button>
          <button
            type="button"
            data-testid="play-hero-bgm-toggle"
            aria-pressed={heroBgmOpen}
            onClick={() => setHeroBgmOpen((open) => !open)}
            className={`${PLAY_MEDIA_BTN_CLASS} ${heroBgmOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-card text-fg hover:border-accent"}`}
          >
            <Music2 size={14} aria-hidden="true" />
            <span>{bt(`${PLAY_BGM_TRACK.titleKo} (${PLAY_BGM_TRACK.durationLabel})`, `${PLAY_BGM_TRACK.titleEn} (${PLAY_BGM_TRACK.durationLabel})`)}</span>
          </button>
        </div>
        {heroVideoOpen ? (
          <video
            controls
            muted
            playsInline
            preload="none"
            poster={PLAY_REEL_CLIP.posterSrc}
            src={PLAY_REEL_CLIP.videoSrc}
            aria-label={bt(PLAY_REEL_CLIP.titleKo, PLAY_REEL_CLIP.titleEn)}
            className={`aspect-video w-full rounded-xl bg-panel object-cover ${THUMB_OUTLINE_CLASS}`}
          >
            <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={lang} label={bt("자막", "Captions")} />
          </video>
        ) : null}
        {heroBgmOpen ? (
          <audio
            controls
            preload="none"
            src={PLAY_BGM_TRACK.src}
            aria-label={bt(PLAY_BGM_TRACK.titleKo, PLAY_BGM_TRACK.titleEn)}
            className="w-full"
          >
            <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={lang} label={bt("자막", "Captions")} />
          </audio>
        ) : null}
      </AtelierPageVisualHero>
    </div>
  </Container>;
}
export default PlayPage;
