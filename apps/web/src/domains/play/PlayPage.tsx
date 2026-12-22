import { PlayComicGuide } from "./PlayComicGuide";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { comicCast } from "@/shared/components/comic/comic-cast";
import type { ComicCastId } from "@/shared/components/comic/comic-cast";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Clock3, Download, Heart, Link2, Search, Shuffle, Trophy, X } from "lucide-react";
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

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { claimMembershipActivity } from "@/platform/membership-wallet-client";
import { SharePageButton } from "@/shared/components/share-page-button";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { copyText } from "@/shared/lib/copy-text";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const FILTERS = [["all", "전체"], ["draw", "드로잉"], ["story", "스토리"], ["sense", "색감"], ["arcade", "아케이드"], ["favorites", "즐겨찾기"]] as const;
export function PlayPage() {
  const [params, setParams] = useSearchParams();
  const [copiedPlayUrl, setCopiedPlayUrl] = useState(false);
  const cast = comicCast(params.get("cast")).id;
  const changeCast = (id: ComicCastId) => { const next = new URLSearchParams(params); next.set("cast", id); setParams(next, { replace: true }); };
  const activeId = params.get("game") ?? undefined; const active = findGame(activeId);
  const activeRewardKey = active
    ? `${active.id}:${safeSeed(params.get("seed"))}:${(params.get("idea") ?? "").slice(0, 30)}`
    : "";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const didMountRef = useRef(false);
  const { journal, toggleFavorite, warning } = usePlayJournal();
  const [today, setToday] = useState(koreaDay);
  const urlQuery = (params.get("q") ?? "").slice(0, 80);
  const urlTab = FILTERS.some(([id]) => id === params.get("tab")) ? params.get("tab")! : "all";
  const [query, setQuery] = useState(urlQuery);
  const [tab, setTab] = useState<string>(urlTab);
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
    setCopiedPlayUrl(false);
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
  const openGame = (id: string, seed?: string) => {
    const next = new URLSearchParams(params); next.set("game", id); next.delete("seed"); next.delete("idea");
    if (seed) next.set("seed", seed); setParams(next);
  };
  const exitGame = () => { const next = new URLSearchParams(params); next.delete("game"); next.delete("seed"); next.delete("idea"); setParams(next); };
  const filtered = PLAY_GAMES.filter((game) => {
    const matchesTab = tab === "all" || (tab === "favorites" ? journal.favorites.includes(game.id) : (game.collection ?? "arcade") === tab);
    return matchesTab && `${game.label} ${game.tagline} ${game.category}`.toLocaleLowerCase("ko-KR").includes(query.trim().toLocaleLowerCase("ko-KR"));
  });
  const todayResults = journal.results.filter((result) => result.day === today);
  const dailyDone = todayResults.some((result) => result.game === "sketch-sprint" && result.label === daily[0]);
  const drawGameCount = filtered.filter((game) => game.collection === "draw").length;
  const storyGameCount = filtered.filter((game) => game.collection === "story").length;
  const senseGameCount = filtered.filter((game) => game.collection === "sense").length;
  const arcadeGameCount = filtered.filter((game) => (game.collection ?? "arcade") === "arcade").length;

  const handleCopyPlayUrl = async () => {
    const suffix = params.toString();
    const ok = await copyText(`${window.location.origin}/play${suffix ? `?${suffix}` : ""}`);
    setCopiedPlayUrl(ok);
  };

  const handleExportPlayCsv = () => {
    const csv = buildPlayCatalogCsv(filtered, journal.favorites, todayResults.length, journal.results.length);
    downloadPlayCatalogCsv("toonstudio-play-catalog.csv", csv);
  };

  if (active) {
    const { Component: Game } = active;
    return <Container className="play-page play-active">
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
  return <Container className="play-page">
    {activeId && <div className="play-warning" role="status">{playStatusText("play.status.page.contentNotFound", "선택한 콘텐츠를 찾지 못했어요. 아래에서 다른 창작 도구를 골라 주세요.")}</div>}
    <SceneHead scene="arcade" size="strip" title="놀이" titleId="play-title" action={{ label: "시작", icon: ArrowRight, onSelect: () => openGame("sketch-sprint", today) }} more={[{ label: "모든 놀이", href: "#play-library" }]} moreLabel="더보기" />
    <div className="my-4">
      <AtelierPageVisualHero
        testId="hero-play"
        imageSrc="/brand/atelier-page-heroes/hero-play.webp"
        imageAlt="로그인 없이 브라우저에서 바로 즐기는 창작 놀이터 일러스트"
        eyebrow="창작 놀이터"
        title="가볍게 여는 창작 놀이터"
        subtitle="로그인 없이 브라우저에서 바로 창작 놀이를 즐겨요."
        chips={[
          { label: "콘텐츠", value: `${PLAY_GAMES.length}종` },
          { label: "오늘 완료", value: `${todayResults.length}건` },
          { label: "즐겨찾기", value: `${journal.favorites.filter((id) => findGame(id)).length}개` },
        ]}
        disclosureLabel="이용 안내 · 작업 연결"
        disclosureCount={3}
      >
        <p className="m-0">로그인 없이 · 이 브라우저에서 바로 실행해요.</p>
        <p className="m-0">창작 근육을 깨우는 작은 실험부터, 가볍게 즐기는 웹툰 게임까지 한곳에 모았어요.</p>
        <p className="m-0">스케치는 PNG·SVG, 팔레트는 CSS, 콘티는 수정 가능한 파일로 저장하고 전문 스튜디오로 이어가요.</p>
      </AtelierPageVisualHero>
    </div>
    <PlayComicGuide cast={cast} onChange={changeCast} />
    <section className="play-daily-row [word-break:keep-all]" aria-label="오늘의 창작과 내 기록">
      <div className="play-daily"><div className="play-daily-label"><span className="play-eyebrow">오늘의 제시어</span><time dateTime={today}>{today.replaceAll("-", ".")} · 한국 표준시</time></div><div className="play-daily-body"><div><h2>{daily[0]}</h2></div><button className="play-button min-h-11" type="button" onClick={() => openGame("sketch-sprint", today)}>{dailyDone ? <Check size={16} /> : <Clock3 size={16} />}{dailyDone ? "다시 그려 보기" : "60초 도전"}</button></div></div>
      <div className="play-journal"><span className="play-eyebrow"><Trophy size={14} /> 내 기록</span><div className="play-journal-counts"><div><strong>{todayResults.length}</strong><span>오늘 완료</span></div><div><strong>{journal.results.length}</strong><span>완료 기록 · 최근 100개</span></div><div><strong>{journal.favorites.filter((id) => findGame(id)).length}</strong><span>즐겨찾기</span></div></div></div>
      <details className="group rounded-xl border border-line bg-panel/60 px-3 py-1 sm:col-span-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>제시어 설명 · 기록 보관 안내</span>
          <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-1 border-t border-line/70 py-2.5 text-xs leading-relaxed text-fg-2">
          <p className="m-0">{daily[1]}</p>
          <p className="m-0 text-fg-3">이 브라우저에만 보관되는 나의 기록이에요.</p>
        </div>
      </details>
    </section>
    {journal.recent.some((id) => findGame(id)) && <nav className="play-recent" aria-label="최근 즐긴 콘텐츠"><span>다시 이어서</span><div role="group" aria-label="최근 즐긴 콘텐츠 바로가기" className="flex flex-wrap items-center gap-2">{journal.recent.filter((id) => findGame(id)).slice(0, 4).map((id) => <button type="button" key={id} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium leading-snug break-keep [overflow-wrap:anywhere] text-fg transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" style={{ minHeight: "44px" }} onClick={() => openGame(id)}><span className="break-keep [overflow-wrap:anywhere]">{findGame(id)!.label}</span><ArrowRight size={13} aria-hidden /></button>)}</div></nav>}
    <details
      aria-label="창작 워밍업 추천 코스"
      data-testid="play-beginner-course"
      className="group my-5 rounded-2xl border border-line bg-card/65 px-4 py-1 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 py-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <div>
          <span className="play-eyebrow">처음 오셨나요?</span>
          <h2 className="m-0 text-sm font-bold text-fg break-keep">1분 창작 워밍업 3단계 추천 코스</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-3 break-keep">
          <span>클릭하면 로그인 없이 즉시 시작돼요</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </span>
      </summary>
      <div className="grid gap-2 border-t border-line/70 pb-4 pt-3 sm:grid-cols-3">
        {[
          { id: "sketch-sprint", step: "손풀기", title: "60초 드로잉 스프린트", desc: "오늘의 제시어를 60초 안에 가볍게 스케치" },
          { id: "quiz", step: "스토리 감각", title: "웹툰 세계관·장르 퀴즈", desc: "인기 작품의 클리셰와 연출 포인트를 퀴즈로 점검" },
          { id: "rps", step: "캐릭터 교감", title: "3D 캐릭터 가위바위보", desc: "실시간 3D 캐릭터 표정·모션 반응과 함께 대결" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => openGame(item.id, item.id === "sketch-sprint" ? today : undefined)}
            className="flex min-h-11 flex-col items-start rounded-xl bg-raised/65 p-3 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="text-xs font-semibold text-fg-3">{item.step}</span>
            <strong className="mt-1 flex items-center gap-1 text-xs font-bold text-fg break-keep [overflow-wrap:anywhere]">
              {item.title} <ArrowRight size={13} aria-hidden />
            </strong>
            <span className="mt-1 text-xs leading-relaxed text-fg-3 break-keep [overflow-wrap:anywhere]">{item.desc}</span>
          </button>
        ))}
      </div>
    </details>
    <section id="play-library" className="play-library" aria-labelledby="play-library-heading">
      <header className="play-library-heading flex flex-wrap items-center justify-between gap-2">
        <div><h2 id="play-library-heading">지금, 어떤 걸 해 볼까요?</h2></div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="play-button min-h-11" type="button" onClick={() => void handleCopyPlayUrl()}>
            <Link2 size={16} aria-hidden="true" />{copiedPlayUrl ? "필터 주소 복사됨" : "놀이터 필터 주소 복사"}
          </button>
          <button className="play-button min-h-11" type="button" onClick={handleExportPlayCsv}>
            <Download size={16} aria-hidden="true" />콘텐츠·기록 요약 CSV
          </button>
          <button className="play-button min-h-11" type="button" disabled={!filtered.length} onClick={() => openGame(filtered[Math.floor(randomFrom(freshSeed())() * filtered.length)].id)}><Shuffle size={16} />하나 골라 주세요</button>
        </div>
      </header>
      <div className="play-filter-row">
        <div
          className="play-filter-tabs flex flex-wrap items-center gap-2"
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
              {id === "all" && <span aria-hidden="true">{PLAY_GAMES.length}</span>}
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
      <SurfaceTelemetryAudioHud
        testId="play-library-telemetry-hud"
        title="창작 놀이터 분야 분포"
        summaryBadge={`표시 ${filtered.length}종 · 오늘 완료 ${todayResults.length}건`}
        locale="ko"
        className="my-3"
        segments={[
          { id: "draw", label: "드로잉", value: drawGameCount, unit: "종", tone: "accent" },
          { id: "story", label: "스토리", value: storyGameCount, unit: "종", tone: "cool" },
          { id: "sense", label: "색감", value: senseGameCount, unit: "종", tone: "good" },
          { id: "arcade", label: "아케이드", value: arcadeGameCount, unit: "종", tone: "warn" },
        ]}
      />
      {warning && <p className="play-warning" role="status">{warning}</p>}
      <span className="sr-only" role="status">{filtered.length}개 콘텐츠</span>
      <ul className="play-card-grid">{filtered.map((game, index) => <li key={game.id} {...introItemProps(index)}><article className="play-content-card">
        <button type="button" className="play-card-open" onClick={() => openGame(game.id)}><div className="play-card-art"><PlayArtwork kind={game.id} /></div><div className="play-card-body"><div className="play-card-category"><span>{game.category}</span><span><Clock3 size={12} />{game.duration ?? "3–5분"}</span></div><h3>{game.label}<ArrowRight size={17} /></h3><span className="line-clamp-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{game.tagline}</span><span className="play-card-mode">{game.localOnly ? "서버 호출 없는 창작 · 결과물/기록 보관" : game.usesCamera ? "카메라·음성 선택 사용 · 버튼 지원" : "웹툰 카탈로그 기반 미니게임"}</span></div></button>
        <button type="button" className="play-card-favorite size-11" aria-label={`${game.label} 즐겨찾기`} aria-pressed={journal.favorites.includes(game.id)} onClick={() => toggleFavorite(game.id)}><Heart size={17} fill={journal.favorites.includes(game.id) ? "currentColor" : "none"} /></button>
      </article></li>)}</ul>
      {!filtered.length && <div className="play-empty"><Search size={28} /><h3>{tab === "favorites" ? playStatusText("play.status.page.favoritesEmpty", "좋아하는 콘텐츠를 모아 보세요.") : playStatusText("play.status.page.searchEmpty", "검색한 콘텐츠가 없어요.")}</h3><p>{tab === "favorites" ? "카드의 하트 버튼을 누르면 여기에 모여요." : "다른 검색어나 분류로 새 놀이를 찾아 보세요."}</p><button type="button" className="play-button min-h-11" onClick={() => { setTab("all"); setQuery(""); const next = new URLSearchParams(params); next.delete("tab"); next.delete("q"); next.delete("game"); setParams(next, { replace: true }); }}>전체 콘텐츠 보기</button></div>}
    </section>
    <section className="play-next-step [word-break:keep-all]"><div><h2>마음에 드는 낙서 하나,<br />다음 작품의 첫 컷으로.</h2></div><div className="play-actions"><Link href="/studio" className="play-button large min-h-11">드로잉 스튜디오 열기 <ArrowRight size={17} /></Link><Link href="/learn" className="play-text-link min-h-11 inline-flex items-center px-1" style={{ minHeight: "44px" }}>배우며 이어가기 ↗</Link></div></section>
    <footer className="play-footer"><details className="min-w-0 flex-1"><summary className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-fg-2">로컬 실행·카탈로그 데이터 기준 안내</summary><div className="mt-2 space-y-1.5"><p>{playStatusText("play.status.page.footerLoadingNote", "새 창작 콘텐츠는 로딩 후 서버·AI API 호출 없이 실행돼요. 첫 방문과 아직 열지 않은 도구의 로딩에는 인터넷이 필요해요. 브라우저 데이터 삭제 시 로컬 초안과 기록도 사라지므로 결과 파일을 보관해 주세요.")}</p><p>웹툰 미니게임은 공개 카탈로그 메타데이터(성인 제외·추정 지표 ≈ 표기)와 자체 안내 일러스트를 사용해요.</p></div></details><SharePageButton path="/play" text="ToonStudio 창작 놀이터 — 드로잉·색감·스토리 실험" label="놀이터 공유" /></footer>
  </Container>;
}
export default PlayPage;
