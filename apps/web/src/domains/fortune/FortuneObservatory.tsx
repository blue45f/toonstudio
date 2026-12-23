import { ComicDialogue } from "@/shared/components/comic/ComicCast";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { comicCast } from "@/shared/components/comic/comic-cast";
import type { ComicCastId } from "@/shared/components/comic/comic-cast";
import { useEffect, useRef, useState } from "react";
import type { ReactNode, FormEvent } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { ArrowRight, ArrowLeft, Search, Star, Compass, BookOpen, Trash2, BookmarkPlus, Heart, Info } from "lucide-react";
import { FORTUNE_EXPERIENCES, FORTUNE_GROUPS, FORTUNE_DISCLAIMER, buildFortuneReading, fortuneKstDate, fortuneReadingText } from "@toonstudio/contracts/fortune";
import type { FortuneBirthInput, FortuneGroup, FortuneReading } from "@toonstudio/contracts/fortune";
import { FortuneBirthFields } from "./FortuneBirthFields";
import { fortuneStatusText } from "./fortune-status-i18n";
import { FortuneCampusDirectory } from "./FortuneCampusDirectory";
import { fortuneCampusRoom } from "./fortune-campus-map";
import { useCampus } from "@/shared/components/spatial-campus/campus-context";
import { FortuneReadingView } from "./FortuneReadingView";
import { readFortunePreferences, writeFortunePreferences, clearFortunePreferences } from "./fortune-observatory-storage";
import type { FortunePreferences } from "./fortune-observatory-storage";
import { FortuneStoryPortal, FortuneJourney } from "./FortuneStoryPortal";
import { FortuneLunaHero } from "./FortuneLunaHero";
import { useFortuneTodayCards } from "./use-fortune-today-cards";
import { FortuneToolHero } from "./FortuneToolHero";
import { fortuneToolFromPathname } from "./fortune-tool-hero";
import { FortuneInteractiveDeck } from "./FortuneInteractiveDeck";
import { FortuneSceneArt } from "./FortuneSceneArt";
import { fortuneSceneTheme, type FortuneSceneTheme } from "./fortune-cinematic-model";
import { FortuneAmbientLayer, FortuneExperienceArt } from "./FortuneVisuals";
import "./fortune-observatory.css";
import "./fortune-cinematic.css";

/** 처음에 펼쳐 두는 운세 카드 수 */
const CATALOG_FIRST = 6;

/** 발견 무대의 장면 테마 — 그룹마다 관측소 장면의 빛을 바꾼다 (도구 히어로의 테마 문법과 같은 대응). */
const DISCOVER_SCENE_THEMES: Record<FortuneGroup, FortuneSceneTheme> = {
  "전체": "violet",
  "사주·역법": "gold",
  "시간의 흐름": "gold",
  "관계·궁합": "rose",
  "카드·상징": "violet",
  "창작·일상": "mint",
};

export function FortuneObservatory({ characterContent, forceCharacter }: { characterContent?: ReactNode; forceCharacter?: boolean }) {
  const session = useSession();
  const accountId = session.data?.user.id ?? null;
  return <FortuneObservatorySession key={accountId === null ? "device" : `account:${accountId}`} accountId={accountId} characterContent={characterContent} forceCharacter={forceCharacter} />;
}

/** Actor changes discard private inputs and select only this account’s device-local notes. */
function FortuneObservatorySession({ characterContent, accountId, forceCharacter }: { characterContent?: ReactNode; accountId: string | null; forceCharacter?: boolean }) {
  const bt = useBilingual("FortuneObservatory");
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // 도구 하위 라우트(/fortune/<tool>)면 그 도구의 첫 장면 히어로를 본문 위에 얹는다.
  const toolTab = fortuneToolFromPathname(location.pathname);
  const campus = useCampus();
  const requested = params.get("content") ?? "";
  const cast = comicCast(params.get("cast")).id;
  const changeCast = (id: ComicCastId) => { const next = new URLSearchParams(params); next.set("cast", id); setParams(next, { replace: true }); };
  const selected = FORTUNE_EXPERIENCES.find((item) => item.id === requested);
  const [group, setGroup] = useState<FortuneGroup>("전체"), [search, setSearch] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false), [preferences, setPreferences] = useState(() => readFortunePreferences(accountId));
  const [birth, setBirth] = useState<FortuneBirthInput>({ date: "", calendar: "solar" });
  const [partner, setPartner] = useState<FortuneBirthInput>({ date: "", calendar: "solar" });
  const [date, setDate] = useState(fortuneKstDate), [month, setMonth] = useState(() => fortuneKstDate().slice(0, 7));
  const [year, setYear] = useState(() => Number(fortuneKstDate().slice(0, 4))), [question, setQuestion] = useState("");
  const [direction, setDirection] = useState<"forward" | "reverse">("forward"), [pick, setPick] = useState<number | null>(null);
  const [tarotDeck, setTarotDeck] = useState<"major-22" | "full-78">("major-22");
  const [reading, setReading] = useState<FortuneReading | null>(null), [running, setRunning] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // 분야 분포는 목록을 펼친 뒤에만 머리 안내에 싣는다.
  const [catalogOpen, setCatalogOpen] = useState(false);
  const toggleNotebook = () => {
    setNotebookOpen(!notebookOpen);
    if (!notebookOpen) requestAnimationFrame(() => {
      const notebook = document.getElementById("fo-notebook");
      notebook?.scrollIntoView({ block: "start" });
      notebook?.focus({ preventScroll: true });
    });
  };
  const sequence = useRef(0), resultHeading = useRef<HTMLHeadingElement>(null), workHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { sequence.current += 1; setReading(null); setError(""); setRunning(false); setPick(null); if (requested) workHeading.current?.focus({ preventScroll: true }); return () => { sequence.current += 1; }; }, [requested]);
  useEffect(() => { if (reading) resultHeading.current?.focus({ preventScroll: true }); }, [reading]);
  const navigate = (id: string) => { setParams(id ? { content: id, cast } : { cast }); if (id) requestAnimationFrame(() => document.getElementById("fortune-workbench")?.scrollIntoView({ block: "start" })); };
  const persist = (next: FortunePreferences) => { setPreferences(next); const stored = writeFortunePreferences(next, accountId); if (!stored) setNotice("이 브라우저에서 저장이 제한되어 있어요. 현재 화면에서만 유지돼요."); return stored; };
  const favorite = (id: string) => persist({ ...preferences, favorites: preferences.favorites.includes(id) ? preferences.favorites.filter((v) => v !== id) : [...preferences.favorites, id] });
  const saveReading = () => { if (!reading) return; const entry = { id: `${reading.id}-${Date.now()}`, title: reading.title, text: fortuneReadingText(reading), savedAt: fortuneKstDate() }; const stored = persist({ ...preferences, notebook: [entry, ...preferences.notebook].slice(0, 12) }); if (stored) setNotice("생일·시간·꿈 원문을 제외한 해석을 이 브라우저의 보관함에 추가했어요."); };
  const saveTodayCards = (text: string) => { const entry = { id: `today-cards-${Date.now()}`, title: "오늘의 카드", text, savedAt: fortuneKstDate() }; const stored = persist({ ...preferences, notebook: [entry, ...preferences.notebook].slice(0, 12) }); if (stored) setNotice(bt("오늘의 카드를 보관했어요. 더보기의 ‘나의 보관함’에서 다시 볼 수 있어요.", "Saved today’s cards. Find them in More › My notebook.")); };
  const todayCards = useFortuneTodayCards(saveTodayCards);
  const invalidateReading = () => { sequence.current += 1; setReading(null); setRunning(false); setError(""); };
  const clearInputs = () => { sequence.current += 1; setBirth({ date: "", calendar: "solar" }); setPartner({ date: "", calendar: "solar" }); setQuestion(""); setPick(null); setReading(null); setError(""); setRunning(false); setNotice("현재 입력과 결과를 지웠어요."); };
  const clearSaved = () => { const ok = clearFortunePreferences(accountId); setPreferences({ favorites: [], notebook: [] }); setNotice(ok ? "관측소의 즐겨찾기와 보관함을 모두 지웠어요." : fortuneStatusText("fortune.status.observatory.storageClearFailed", "브라우저 저장소를 지울 수 없어요. 브라우저 설정에서 사이트 데이터를 확인해 주세요.")); };
  const run = async (event: FormEvent) => {
    event.preventDefault(); if (!selected || running) return;
    if (selected.id.startsWith("tarot") && pick === null) { setError("마음이 가는 카드를 먼저 골라 주세요."); return; }
    const request = ++sequence.current; setRunning(true); setError(""); setReading(null);
    try { const result = await buildFortuneReading(selected.id, { birth, partner, date, month, year, question, pick: pick ?? 0, cycleDirection: direction, tarotDeck }); if (request === sequence.current) setReading(result); }
    catch (cause) { if (request === sequence.current) setError(cause instanceof Error ? cause.message : "입력값을 확인하고 다시 열어 주세요."); }
    finally { if (request === sequence.current) setRunning(false); }
  };
  const visible = FORTUNE_EXPERIENCES.filter((item) => (group === "전체" || item.group === group) && (!favoritesOnly || preferences.favorites.includes(item.id)) && `${item.title} ${item.subtitle} ${item.tag} ${item.group}`.includes(search.trim()));
  // 발견 카탈로그 구도 (디자인 웨이브 21): 첫 발견은 무대 아래 피처드 장면 카드로 세우고,
  // 나머지는 종속 그리드로 내린다. 필터·검색 상태에서도 "지금 고른 발견의 첫 장면" 규칙은 같다.
  const featuredExperience = visible[0];
  const catalogExperiences = visible.slice(1);
  const sajuTimeCount = visible.filter((item) => item.group === "사주·역법" || item.group === "시간의 흐름").length;
  const relationCount = visible.filter((item) => item.group === "관계·궁합").length;
  const tarotSymbolCount = visible.filter((item) => item.group === "카드·상징").length;
  const creativeLifeCount = visible.filter((item) => item.group === "창작·일상").length;
  // 도구 하위 라우트(/fortune/<tool>)에서는 쿼리 파라미터와 무관하게 캐릭터 운세를 바로 연다.
  if (requested === "character" || forceCharacter) return <div className="fortune-observatory fo-legacy">{characterContent}
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-8 sm:px-6">
      {toolTab && <SiteDisclosure id="fortune-tool-intro" title={bt("이 운세 알아보기", "About this reading")} className={cn("mt-4", TUCKED_FOLD)}><FortuneToolHero tab={toolTab} /></SiteDisclosure>}
    </div>
  </div>;
  return <div className="fortune-observatory" data-fortune-experience="cinematic-v2" data-campus-domain={campus ? "fortune" : undefined} data-fortune-room={fortuneCampusRoom(requested)?.id}>
    {!campus && <FortuneAmbientLayer theme={selected ? fortuneSceneTheme(selected.id) : "violet"} />}
    <SceneHead
      scene="fortune"
      size="strip"
      title={bt("운세", "Fortune")}
      titleId="fortune-title"
      moreLabel={bt("더보기", "More")}
      more={[
        { id: "notebook", label: bt(`나의 보관함 ${preferences.notebook.length}`, `My notebook ${preferences.notebook.length}`), icon: BookOpen, active: notebookOpen, onSelect: toggleNotebook },
        { id: "character", label: bt("캐릭터 웹툰 운세", "Character webtoon readings"), icon: BookmarkPlus, onSelect: () => navigate("character") },
        ...(selected ? [] : todayCards.actions),
        { id: "mood", label: bt("마음으로 고르기", "Pick by mood"), icon: Heart, opensPanel: true, onSelect: () => openTuckedFold("fortune-by-mood") },
        { id: "criteria", label: bt("운세를 보는 기준", "How readings work"), icon: Info, opensPanel: true, onSelect: () => openTuckedFold("fortune-criteria") },
      ]}
    />
    {!selected && <FortuneLunaHero cards={todayCards.cards} />}
    {requested && !selected && <p role="status" className="fo-help">알 수 없는 콘텐츠 주소예요. 아래에서 원하는 운세를 선택해 주세요.</p>}
    {selected && <section className="fo-workbench" id="fortune-workbench" data-theme={fortuneSceneTheme(selected.id)} data-running={running} aria-labelledby="fortune-work-title">
      <div className="fo-work-head"><div className="fo-work-copy"><p className="fo-eyebrow">{selected.group} · {selected.tag}</p><h2 id="fortune-work-title" ref={workHeading} tabIndex={-1}>{selected.glyph} {selected.title}</h2><p>{selected.subtitle}</p></div><div className="fo-work-visual"><FortuneExperienceArt experience={selected} compact /></div><button type="button" className="fo-icon-button" onClick={() => navigate("")} aria-label="콘텐츠 선택으로 돌아가기"><ArrowLeft size={19} /></button></div>
      <FortuneJourney hasReading={Boolean(reading)} running={running} />
      {!reading && <ComicDialogue cast={cast}>{comicCast(cast).intro} {selected.title}의 단서를 준비하고, 아래 버튼으로 첫 컷을 열어 주세요.</ComicDialogue>}
      <form onSubmit={run} className="fo-form" aria-busy={running}>
        {(selected.input === "birth" || selected.input === "pair") && <FortuneBirthFields label={selected.input === "pair" ? "나의 생년월일" : "생년월일로 시작하기"} value={birth} onChange={(value) => { setBirth(value); invalidateReading(); }} />}
        {selected.input === "pair" && <FortuneBirthFields label="상대의 생년월일" value={partner} onChange={(value) => { setPartner(value); invalidateReading(); }} />}
        {selected.input === "dream" && <label className="fo-dream-label" htmlFor="fo-dream">기억나는 꿈의 장면<textarea id="fo-dream" value={question} onChange={(e) => { setQuestion(e.target.value); invalidateReading(); }} required maxLength={600} rows={4} placeholder="예: 달빛이 비치는 바다에서 고양이와 여행했어요." /><span className="fo-help">한국어 상징 검색 · 최대 600자 · 진단이나 길흉 예측이 아니에요.</span></label>}
        {selected.input === "dream" && <div className="fo-dream-prompts" aria-label="꿈의 상징 입력 도움">{["고양이", "바다", "하늘", "나무", "집"].map((symbol) => <button type="button" key={symbol} onClick={() => { setQuestion((current) => `${current}${current ? " " : ""}${symbol}`.slice(0, 600)); invalidateReading(); }}>+ {symbol}</button>)}</div>}
        {["cookie", "rest", "lucky"].includes(selected.id) && <div className="fo-symbol-prelude"><FortuneSceneArt theme={fortuneSceneTheme(selected.id)} closeup /><div><h3>{selected.id === "cookie" ? "오늘, 나에게 도착한 작은 문장" : selected.id === "rest" ? "쉬어 가는 컷도 필요하니까" : "다음 장면을 물들일 색을 만나세요"}</h3><p>생년월일 없이 가볍게 시작해요. 아래 버튼으로 첫 장을 펼쳐 보세요.</p></div></div>}
        <div className="fo-query-fields">
          {(["almanac", "monthly"].includes(selected.id)) && <label htmlFor="fo-month">조회할 달<input id="fo-month" type="month" value={month} required min="1900-01" max="2050-12" onChange={(e) => { setMonth(e.target.value); invalidateReading(); }} /></label>}
          {(["yearly", "terms"].includes(selected.id)) && <label htmlFor="fo-year">조회 연도<input id="fo-year" type="number" value={year} required min={1900} max={2050} onChange={(e) => { setYear(Number(e.target.value)); invalidateReading(); }} /></label>}
          {(["today", "tomorrow", "weekly", "romance", "money", "career", "study", "creative", "zodiac", "tarot", "tarot-three"].includes(selected.id)) && <label htmlFor="fo-date">기준 날짜<input id="fo-date" type="date" value={date} required min="1900-01-01" max="2050-12-24" onChange={(e) => { setDate(e.target.value); invalidateReading(); }} /></label>}
          {selected.id === "cycles" && (
            <div className="space-y-1.5">
              <label htmlFor="fo-direction">대운 진행 방향<select id="fo-direction" value={direction} onChange={(e) => { setDirection(e.target.value === "reverse" ? "reverse" : "forward"); invalidateReading(); }}><option value="forward">순행 (직접 선택)</option><option value="reverse">역행 (직접 선택)</option></select><span className="fo-help">성별로 자동 판정하지 않아요.</span></label>
              <svg viewBox="0 0 280 42" className="h-9 w-full max-w-xs text-fg-2" aria-hidden="true">
                <g className={direction === "forward" ? "text-accent" : "text-fg-2"}>
                  <path d="M24 14 H126 M120 9 L128 14 L120 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <text x="76" y="34" textAnchor="middle" fill="currentColor" fontSize="10" fontWeight={direction === "forward" ? "700" : "500"}>순행 흐름 →</text>
                </g>
                <g className={direction === "reverse" ? "text-accent" : "text-fg-2"}>
                  <path d="M256 14 H154 M160 9 L152 14 L160 19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <text x="204" y="34" textAnchor="middle" fill="currentColor" fontSize="10" fontWeight={direction === "reverse" ? "700" : "500"}>← 역행 흐름</text>
                </g>
              </svg>
            </div>
          )}
        </div>
        {selected.id.startsWith("tarot") && (
          <div className="space-y-1.5">
            <label htmlFor="fo-tarot-deck">타로 덱<select id="fo-tarot-deck" value={tarotDeck} onChange={(event) => { setTarotDeck(event.target.value === "full-78" ? "full-78" : "major-22"); setPick(null); invalidateReading(); }}><option value="major-22">기존 메이저 22장</option><option value="full-78">전체 78장 · 창작 질문</option></select><span className="fo-help">선택한 덱의 카드 뒷면에서 한 장을 고르면 결과를 열어요. 같은 날짜·덱·위치는 같은 결과예요.</span></label>
            <svg viewBox="0 0 320 44" className="h-10 w-full max-w-sm text-fg-2" aria-hidden="true">
              <g className={tarotDeck === "major-22" ? "text-accent" : "text-fg-2"}>
                <rect x="8" y="6" width="136" height="32" rx="8" fill="currentColor" fillOpacity={tarotDeck === "major-22" ? 0.14 : 0.05} stroke="currentColor" strokeWidth="1.2" />
                <text x="76" y="25" textAnchor="middle" fill="currentColor" fontSize="10.5" fontWeight={tarotDeck === "major-22" ? "700" : "500"}>메이저 22장 (큰 흐름)</text>
              </g>
              <g className={tarotDeck === "full-78" ? "text-accent" : "text-fg-2"}>
                <rect x="160" y="6" width="152" height="32" rx="8" fill="currentColor" fillOpacity={tarotDeck === "full-78" ? 0.14 : 0.05} stroke="currentColor" strokeWidth="1.2" />
                <text x="236" y="25" textAnchor="middle" fill="currentColor" fontSize="10.5" fontWeight={tarotDeck === "full-78" ? "700" : "500"}>전체 78장 (세부 상황)</text>
              </g>
            </svg>
          </div>
        )}
        {selected.id.startsWith("tarot") && <FortuneInteractiveDeck key={`${selected.id}:${tarotDeck}`} size={tarotDeck === "full-78" ? 78 : 22} value={pick} onChange={(value) => { setPick(value); invalidateReading(); }} three={selected.id === "tarot-three"} />}
        <div className="fo-form-actions"><button className="fo-button fo-primary" type="submit" disabled={running}>{running ? "해석을 펼치고 있어요…" : `${selected.title} 열기`}<ArrowRight size={16} /></button><button type="button" className="fo-button" onClick={clearInputs}>입력·결과 지우기</button><span>추가 요금 · API 키 · 가입 없이</span></div>
        {running && <div className="fo-analysis-sequence" role="status" aria-live="polite"><div className="fo-analysis-sigil"><span>{selected.glyph}</span><i /></div><div><strong>남겨 주신 단서를 한 장면씩 읽고 있어요</strong><p>입력 확인 → 상징 계산 → 관계 연결 → 해석 구성</p><div className="fo-analysis-track"><i /></div></div></div>}
        {error && <p role="alert" className="fo-error">{error}</p>}
      </form>
      {reading && <div className="fo-result-wrap"><div className="fo-result-toolbar"><h2 ref={resultHeading} tabIndex={-1}>나의 해석 리포트</h2><button type="button" className="fo-button" onClick={saveReading}><BookmarkPlus size={16} />해석 보관</button></div><p className="fo-help">‘해석 보관’을 누를 때만 저장해요. 생일·시간·꿈 원문은 저장하지 않아요.</p><FortuneReadingView key={`${reading.id}-${reading.generatedFor}-${sequence.current}`} reading={reading} cast={cast} onCastChange={changeCast} /></div>}
    </section>}
    <SiteDisclosure title={bt("다른 운세", "Other readings")} badge={<span className="text-sm text-fg-2">{FORTUNE_EXPERIENCES.length}</span>} className="mt-8" defaultOpen={Boolean(requested && !selected)} onToggle={setCatalogOpen}>
    <section className="fo-discover" aria-labelledby="fo-discover-title"><div className="fo-discover-stage bg-scrim text-on-scrim"><div className="fo-discover-scene" aria-hidden="true"><FortuneSceneArt theme={DISCOVER_SCENE_THEMES[group]} fill /></div><div className="fo-discover-head"><div><h2 id="fo-discover-title">오늘은 무엇이 궁금한가요?</h2></div></div>
      <div className="fo-search-row"><label className="fo-search bg-scrim/70 border-on-scrim/20 text-on-scrim"><Search size={18} aria-hidden="true" className="fo-search-icon" /><span className="sr-only">운세 콘텐츠 검색</span><input className="text-on-scrim placeholder:text-on-scrim/60" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="만세력, 궁합, 타로…" type="search" /></label><button type="button" className="fo-button" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}><Star size={16} />즐겨찾기 {preferences.favorites.length}</button></div>
      {campus
        ? <FortuneCampusDirectory group={selected?.group ?? group} onSelect={(next) => { setGroup(next); setSearch(""); setFavoritesOnly(false); navigate(""); }} />
        : <div className="fo-filters" aria-label="콘텐츠 카테고리">{FORTUNE_GROUPS.map((name) => <button type="button" key={name} aria-pressed={group === name} onClick={() => setGroup(name)}>{name}</button>)}</div>}</div>
      <p className="fo-count" role="status">{visible.length}개의 콘텐츠</p>
      {featuredExperience && <article className="fo-experience fo-experience-featured" data-group={featuredExperience.group}><div className="fo-card-header"><span className="fo-card-meta"><span className="fo-glyph" aria-hidden="true">{featuredExperience.glyph}</span><small>{featuredExperience.tag}</small></span><button type="button" className="fo-favorite" onClick={() => favorite(featuredExperience.id)} aria-pressed={preferences.favorites.includes(featuredExperience.id)} aria-label={`${featuredExperience.title} 즐겨찾기`}><Star size={16} fill={preferences.favorites.includes(featuredExperience.id) ? "currentColor" : "none"} /></button></div><button type="button" className="fo-experience-open" onClick={() => navigate(featuredExperience.id)}><span className="fo-featured-art"><FortuneExperienceArt experience={featuredExperience} /></span><span className="fo-featured-copy"><h3>{featuredExperience.title}</h3><p>{featuredExperience.subtitle}</p><span className="fo-card-bottom">{featuredExperience.group}<ArrowRight size={16} aria-hidden="true" /></span></span></button></article>}
      <div className="fo-catalog">{(showAll ? catalogExperiences : catalogExperiences.slice(0, CATALOG_FIRST)).map((item, i) => <article key={item.id} className="fo-experience" data-group={item.group} style={{ animationDelay: `${Math.min(i + 1, 8) * 35}ms` }}><div className="fo-card-header"><span className="fo-card-meta"><span className="fo-glyph" aria-hidden="true">{item.glyph}</span><small>{item.tag}</small></span><button type="button" className="fo-favorite" onClick={() => favorite(item.id)} aria-pressed={preferences.favorites.includes(item.id)} aria-label={`${item.title} 즐겨찾기`}><Star size={16} fill={preferences.favorites.includes(item.id) ? "currentColor" : "none"} /></button></div><button type="button" className="fo-experience-open" onClick={() => navigate(item.id)}><FortuneExperienceArt experience={item} compact /><h3>{item.title}</h3><p>{item.subtitle}</p><span className="fo-card-bottom">{item.group}<ArrowRight size={16} aria-hidden="true" /></span></button></article>)}</div>
      {!showAll && catalogExperiences.length > CATALOG_FIRST && <button type="button" className="fo-button mx-auto mt-4 flex min-h-11" onClick={() => setShowAll(true)}>{bt(`운세 ${catalogExperiences.length - CATALOG_FIRST}개 더보기`, `${catalogExperiences.length - CATALOG_FIRST} more readings`)}</button>}
      {!visible.length && <div className="fo-empty"><Compass size={28} /><h3>아직 찾지 못한 이야기</h3><p>다른 검색어나 카테고리로 살펴보세요.</p><button className="fo-button" type="button" onClick={() => { setSearch(""); setGroup("전체"); setFavoritesOnly(false); }}>전체 콘텐츠 보기</button></div>}
      {catalogOpen ? <SurfaceTelemetryAudioHud
        testId="fortune-observatory-telemetry-hud"
        title="운세 관측소 분야 분포"
        summaryBadge={`표시 ${visible.length}종 · 보관 ${preferences.notebook.length}건`}
        locale="ko"
        className="mt-3"
        segments={[
          { id: "saju", label: "역법·시간", value: sajuTimeCount, unit: "종", tone: "accent" },
          { id: "rel", label: "관계·궁합", value: relationCount, unit: "종", tone: "warn" },
          { id: "card", label: "타로·상징", value: tarotSymbolCount, unit: "종", tone: "cool" },
          { id: "life", label: "창작·일상", value: creativeLifeCount, unit: "종", tone: "good" },
        ]}
      /> : null}
    </section>
    </SiteDisclosure>
    {notebookOpen && <section className="fo-notebook" id="fo-notebook" tabIndex={-1} aria-label="나의 운세 보관함"><div className="fo-discover-head"><div><h2>나의 보관함</h2><p>{accountId ? "이 계정에서 이 브라우저에 보관한 해석 · 최근 12개 · 서버 동기화 없음" : "로그아웃 상태의 기기 공용 기록 · 최근 12개"}</p></div><button type="button" className="fo-button" onClick={clearSaved}><Trash2 size={15} />즐겨찾기·보관함 비우기</button></div>{preferences.notebook.length ? preferences.notebook.map((entry) => <details key={entry.id}><summary>{entry.title} · {entry.savedAt}</summary><pre>{entry.text}</pre><button type="button" className="fo-button" onClick={() => persist({ ...preferences, notebook: preferences.notebook.filter((n) => n.id !== entry.id) })}>이 기록 삭제</button></details>) : <p className="fo-help">결과에서 ‘해석 보관’을 누르면 이곳에 모여요. 저장은 선택이며 언제든 지울 수 있어요.</p>}</section>}
    <SiteDisclosure id="fortune-by-mood" title={bt("마음으로 고르기", "Pick by mood")} className={cn("mt-4", TUCKED_FOLD)}><FortuneStoryPortal onNavigate={navigate} compact={Boolean(selected)} cast={cast} onCastChange={changeCast} /></SiteDisclosure>
    <p className="fo-notice" role="status" aria-live="polite">{notice}</p>
    <SiteDisclosure id="fortune-criteria" title={bt("운세를 보는 기준", "How readings work")} className={cn("mt-4", TUCKED_FOLD)}>
      <p className="fo-safety text-xs">{FORTUNE_DISCLAIMER}</p>
      <p className="mt-2 text-xs text-fg-3">브라우저 로컬 계산 · 한국 표준시(1900~2050년) 기준 창작·일상 참고 콘텐츠예요. 생년월일은 서버로 보내지 않아요.</p>
    </SiteDisclosure>
  </div>;
}
