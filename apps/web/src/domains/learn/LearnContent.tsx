import { QueryInput } from "@/shared/components/QueryInput";
import { BookOpen, Compass, PenTool, Play, Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Route, Routes, useLocation, useParams, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LearnSceneHead } from "./LearnSceneHead";
import { lessonArt } from "./lesson-art";
import { LESSONS, TERMS } from "./learning-content";
import { matchesSearch, type Lesson } from "./learning-model";
import { glossaryInitial, GLOSSARY_INITIALS } from "./learning-glossary-index";
import { DIRECTION_MODES } from "./direction/direction-lab-registry";
import { LAB_CONFIGS } from "./learning-lab-state";
import { CourseProgressRing, ThreeCutStoryboardDiagram } from "./LearnVisualDiagrams";
import { GlossaryFramingStudy } from "./GlossaryFramingStudy";
import { LessonSession } from "./LessonSession";
import { useLearningProgress, type LearningStore } from "./use-learning-progress";
import { learnStatusText } from "./learn-status-i18n";

import "./learning.css";
import "./learning-lesson.css";
import "./learning-practice.css";

const INITIAL_VISIBLE = 24;
const lessonUrl = (id: string) => `/learn/lessons/${encodeURIComponent(id)}`;
const termUrl = (id: string) => `/learn/glossary?term=${encodeURIComponent(id)}`;

function LessonTile({ lesson, store }: { lesson: Lesson; store: LearningStore }) {
  const bt = useBilingual("domains.learn.LearnContent");
  const completed = Boolean(store.progress.lessons[lesson.id]?.completed);
  const minutes = bt(`약 ${lesson.minutes}분`, `About ${lesson.minutes} min`);
  return (
    <PictureTile
      to={lessonUrl(lesson.id)}
      ratio="square"
      art={<img src={lessonArt(lesson)} alt="" width={480} height={480} loading="lazy" decoding="async" />}
      label={lesson.title.replace(/^툰스튜디오 실습 \S+ /u, "")}
      note={minutes}
      selected={completed}
      description={`${minutes}${completed ? `, ${bt("완료", "Done")}` : ""}. ${lesson.summary}`}
    />
  );
}

/** 주소 갱신이 끝나기 전에 다음 조건을 눌러도 앞서 쓴 검색어를 보존한다. */
function useLearningFilters(section: "curriculum" | "glossary") {
  const [params, setParams] = useSearchParams();
  const pending = useRef<{ base: URLSearchParams; next: URLSearchParams } | null>(null);

  function setFilter(key: "q" | "track" | "category" | "initial" | "saved", value: string) {
    // 뒤로 가기·링크 이동 후에는 새 주소의 조건으로 시작한다.
    const updated = new URLSearchParams(pending.current?.base === params ? pending.current.next : params);
    if (section === "glossary") updated.delete("term");
    if (value) updated.set(key, value);
    else updated.delete(key);
    pending.current = { base: params, next: updated };
    setParams(updated, { replace: key === "q" });
  }

  function resetFilters() {
    const next = new URLSearchParams();
    pending.current = { base: params, next };
    setParams(next);
  }

  return { params, setFilter, resetFilters };
}

function Curriculum({ store }: { store: LearningStore }) {
  const bt = useBilingual("domains.learn.LearnContent");
  const { params, setFilter, resetFilters } = useLearningFilters("curriculum");
  const query = (params.get("q") ?? "").slice(0, 200);
  const track = ["foundation", "studio"].includes(params.get("track") ?? "") ? params.get("track") : "all";
  const filtered = LESSONS.filter((lesson) => (
    track === "all" || lesson.track === track
  ) && matchesSearch(query, [
    lesson.title,
    lesson.summary,
    ...lesson.terms.map((id) => TERMS.find((term) => term.id === id)?.name ?? ""),
  ]));
  const next = LESSONS.find((lesson) => !store.progress.lessons[lesson.id]?.completed) ?? LESSONS[0];
  const count = LESSONS.filter((lesson) => store.progress.lessons[lesson.id]?.completed).length;
  return (
    <>
      <header className="learn-hero">
        <div>
          <p className="learn-eyebrow">웹툰 제작 실습실</p>
          <h1>읽고, 움직여 보고<br />나만의 한 컷으로</h1>
          <p className="learn-intro">이야기의 첫 문장부터 완성 원고까지.<br />눈으로 이해하고 직접 실험하는 웹툰 제작 수업이에요.</p>
          <div className="learn-actions">
            <Link className="learn-primary" to={lessonUrl(next.id)}><Play size={15} aria-hidden="true" />{count ? "이어서 학습하기" : "첫 수업 시작하기"} <span aria-hidden="true">→</span></Link>
            <Link className="learn-secondary" to="/learn/glossary"><BookOpen size={15} aria-hidden="true" />용어부터 찾아보기</Link>
          </div>
        </div>
        <aside className="learn-hero-note space-y-3" aria-label="학습 방법">
          <img
            src="/brand/workflow-20260928/learn-640.webp"
            alt="웹툰 제작 단계별 학습 흐름 일러스트"
            loading="lazy"
            decoding="async"
            className="h-32 w-full rounded-xl border border-line object-cover"
          />
          <span className="learn-eyebrow">첫 세 컷의 설계</span>
          <ThreeCutStoryboardDiagram />
          <h2>작은 콘티부터 시작하세요</h2>
          <p>선이 완벽하지 않아도 괜찮아요. 독자가 무엇을, 어떤 순서로 읽을지 먼저 실험해 보세요.</p>
          <span className="learn-small">학습용 도식 · 작품 예시 아님</span>
        </aside>
      </header>
      <section className="learn-summary" aria-label="학습 현황">
        <div><strong>{LESSONS.length}</strong><span>수업</span></div>
        <div><strong>{TERMS.length}</strong><span>핵심 용어</span></div>
        <div><strong>{Object.keys(LAB_CONFIGS).length + DIRECTION_MODES.length}</strong><span>조작형 예제</span></div>
        <div className="learn-progress-summary">
          <CourseProgressRing value={count} max={LESSONS.length} label="전체 커리큘럼 진행률" caption={`내 진행률 ${count} / ${LESSONS.length}`} size={48} />
          <label htmlFor="learn-overall-progress">내 진행률 <strong>{count} / {LESSONS.length}</strong></label>
          <progress id="learn-overall-progress" value={count} max={LESSONS.length} />
          <span className="learn-small">현재 브라우저에 저장</span>
        </div>
      </section>
      <section aria-labelledby="learn-curriculum-title">
        <div className="learn-section-heading">
          <div><p className="learn-eyebrow">커리큘럼</p><h2 id="learn-curriculum-title">한 편을 만드는 순서</h2></div>
          <p className="learn-small">설명 → 예제 → 실습 → 확인 퀴즈</p>
        </div>
        <div className="learn-filters">
          <label className="learn-search-label" htmlFor="learn-course-search">강좌 검색
            <QueryInput
              id="learn-course-search"
              type="search"
              maxLength={200}
              value={query}
              placeholder="콘티, 채색, 말풍선…"
              onChange={(event) => setFilter("q", event.currentTarget.value)}
            />
          </label>
          <label>학습 과정
            <select
              value={track ?? "all"}
              onChange={(event) => setFilter("track", event.currentTarget.value)}
            >
              <option value="all">전체 과정</option>
              <option value="foundation">제작 기초</option>
              <option value="studio">툰스튜디오 실습</option>
            </select>
          </label>
        </div>
        <p className="learn-small" role="status">검색 결과 {filtered.length}개</p>
        {filtered.length
          ? <PictureGrid label={bt("강좌 목록", "Lessons")}>{filtered.map((lesson) => <LessonTile key={lesson.id} lesson={lesson} store={store} />)}</PictureGrid>
          : <div className="learn-empty"><h3>{learnStatusText("learn.status.content.lessonsEmpty", "일치하는 강좌가 없어요.")}</h3><p>{bt("다른 키워드 또는 전체 과정을 선택해 보세요.", "Try another keyword or choose all courses.")}</p><button type="button" onClick={resetFilters}>{bt("검색 초기화", "Reset search")}</button></div>}
      </section>
      <section className="learn-banner">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <img
            src="/images/section-learn.webp"
            alt="툰스튜디오 웹툰 학습 및 실습실 장면"
            loading="lazy"
            decoding="async"
            className="h-24 w-36 shrink-0 rounded-xl border border-line object-cover"
          />
          <div><p className="learn-eyebrow">학습에서 작업으로</p><h2>배운 것을 툰스튜디오에서</h2><p>새 탭에서 직접 따라 하는 기본 실습부터 시작해요. 작업 자동 생성이나 자동 채점 기능은 아니에요.</p></div>
        </div>
        <Link className="learn-secondary" to="/learn/studio"><Compass size={15} aria-hidden="true" />실습 과정 살펴보기 →</Link>
      </section>
    </>
  );
}

function LessonDetail({ store }: { store: LearningStore }) {
  const { lessonId } = useParams();
  const lesson = LESSONS.find((item) => item.id === lessonId);
  if (!lesson) return <LearningNotFound />;
  return <LessonSession key={lesson.id} lesson={lesson} store={store} />;
}

function Glossary({ store }: { store: LearningStore }) {
  const bt = useBilingual("domains.learn.LearnContent");
  const { params, setFilter, resetFilters } = useLearningFilters("glossary");
  const location = useLocation();
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE);
  const query = (params.get("q") ?? "").slice(0, 200);
  const categories = [...new Set(TERMS.map((term) => term.category))];
  const category = categories.includes(params.get("category") ?? "") ? params.get("category") : "all";
  const selected = params.get("term");
  const bookmarksOnly = params.get("saved") === "1";
  const initial = GLOSSARY_INITIALS.find((value) => value === params.get("initial")) ?? "";
  const visible = TERMS.filter((term) => (
    !selected || term.id === selected
  ) && (
    category === "all" || term.category === category
  ) && (
    !bookmarksOnly || store.progress.bookmarks.includes(term.id)
  ) && (!initial || glossaryInitial(term.name) === initial) && matchesSearch(query, [term.name, term.english, term.definition, ...term.aliases]));
  const autoExpand =
    Boolean(query.trim()) ||
    category !== "all" ||
    Boolean(selected) ||
    bookmarksOnly ||
    Boolean(location.hash) || Boolean(initial);
  const windowedVisible = autoExpand ? visible : visible.slice(0, visibleLimit);
  const remainingTerms = Math.max(0, visible.length - windowedVisible.length);

  return (
    <>
      <LearnSceneHead
        scene="types"
        title={bt("용어 사전", "Glossary")}
        more={[{ id: "glossary-saved", label: bookmarksOnly ? bt("전체 용어 보기", "All terms") : bt(`저장한 용어 ${store.progress.bookmarks.length}`, `Saved terms ${store.progress.bookmarks.length}`), icon: Star, active: bookmarksOnly, onSelect: () => setFilter("saved", bookmarksOnly ? "" : "1") }]}
      />
      <PageExtra><p className="learn-intro">{bt("쓰이는 장면과 헷갈리는 개념까지 함께 익혀 보세요. 용어는 제작 맥락에서 풀어쓴 설명이라 도구별 기능과 메뉴 이름은 달라질 수 있어요.", "Learn where each term is used and what it is often confused with. Terms are explained for webtoon production, so feature and menu names can differ between tools.")}</p></PageExtra>
      <div className="learn-filters">
        <label className="learn-search-label" htmlFor="learn-term-search">{bt("용어 검색", "Search terms")}
          <QueryInput id="learn-term-search" type="search" maxLength={200} value={query} placeholder={bt("소실점, clipping, 밑색…", "vanishing point, clipping…")} onChange={(event) => setFilter("q", event.currentTarget.value)} />
        </label>
        <label>{bt("분류", "Category")}
          <select value={category ?? "all"} onChange={(event) => setFilter("category", event.currentTarget.value)}>
            <option value="all">{bt("전체 분류", "All categories")}</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <details className="learn-glossary-index" open={Boolean(initial)}>
        <summary>{bt("가나다순으로 찾기", "Browse by first letter")}{initial ? ` · ${initial}` : ""}</summary>
        <div className="learn-actions" role="group" aria-label={bt("용어 첫 글자", "First letter")}>
          <button type="button" aria-pressed={!initial} onClick={() => setFilter("initial", "")}>{bt("전체", "All")}</button>
          {GLOSSARY_INITIALS.filter((value) => TERMS.some((term) => glossaryInitial(term.name) === value)).map((value) => <button key={value} type="button" aria-pressed={initial === value} onClick={() => setFilter("initial", value)}>{value}</button>)}
        </div>
      </details>
      <p className="learn-small" role="status">{bt(`${visible.length}개 용어`, `Terms: ${visible.length}`)}</p>
      {selected && <p><Link className="learn-back" to="/learn/glossary">{bt("← 전체 용어 보기", "← All terms")}</Link></p>}
      {visible.length ? (
        <>
          <div className="learn-term-grid">
            {windowedVisible.map((term) => (
              <article className="learn-term-card" key={term.id}>
                <div className="learn-card-top">
                  <span className="learn-tag">{term.category}</span>
                  <button type="button" className="min-h-11 min-w-11" aria-label={bt(`${term.name} 저장`, `Save ${term.name}`)} aria-pressed={store.progress.bookmarks.includes(term.id)} onClick={() => store.toggleBookmark(term.id)}>
                    {store.progress.bookmarks.includes(term.id) ? bt("저장됨 ★", "Saved ★") : bt("저장 ☆", "Save ☆")}
                  </button>
                </div>
                <h2><Link to={termUrl(term.id)}>{term.name}</Link></h2>
                <p className="learn-english">{term.english}{term.aliases.length ? ` · ${term.aliases.join(" / ")}` : ""}</p>
                <p>{term.definition}</p>
                {visible.length === 1 ? <GlossaryFramingStudy term={term.id} /> : null}
                <details open={selected === term.id}>
                  <summary>{bt("예시와 주의점 읽기", "Examples and cautions")}</summary>
                  <h3>{bt("이렇게 사용해요", "How to use it")}</h3><p>{term.example}</p>
                  <h3>{bt("헷갈리지 마세요", "Do not confuse")}</h3><p>{term.caution}</p>
                </details>
                <Link className="learn-next" to={lessonUrl(term.lesson)}>{bt("관련 강좌에서 실험하기 →", "Try it in a lesson →")}</Link>
              </article>
            ))}
          </div>
          {remainingTerms > 0 ? (
            <div className="learn-actions">
              <button
                type="button"
                className="min-h-11 min-w-11"
                onClick={() => setVisibleLimit((prev) => prev + INITIAL_VISIBLE)}
              >
                {bt(`항목 더보기 (남은 ${remainingTerms}개)`, `Show more (${remainingTerms} left)`)}
              </button>
              <button
                type="button"
                className="min-h-11 min-w-11"
                onClick={() => setVisibleLimit(visible.length)}
              >
                {bt("전체 펼치기", "Show all")}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="learn-empty">
          <h2>{selected ? learnStatusText("learn.status.content.termNotFound", "해당 용어를 찾을 수 없어요.") : learnStatusText("learn.status.content.termEmpty", "조건에 맞는 용어가 없어요.")}</h2>
          <p>{bt("검색어와 분류를 바꾸거나 저장한 용어 필터를 해제해 보세요.", "Change the search or category, or turn off the saved terms filter.")}</p>
          <button type="button" onClick={resetFilters}>{bt("전체 용어 보기", "All terms")}</button>
        </div>
      )}
    </>
  );
}

function StudioCourses({ store }: { store: LearningStore }) {
  const bt = useBilingual("domains.learn.LearnContent");
  return (
    <>
      <LearnSceneHead
        scene="desk"
        title={bt("스튜디오 실습", "Studio practice")}
        action={{ label: bt("스튜디오 열기", "Open Studio"), icon: PenTool, to: "/studio" }}
      />
      <PageExtra><p className="learn-intro">{bt("툰스튜디오를 열어 따라 하는 자율 실습이에요. 종이 또는 다른 드로잉 도구에서도 기본 과제를 연습할 수 있어요.", "Self-paced practice you follow in ToonStudio. You can also do the basic exercises on paper or in another drawing tool.")}</p></PageExtra>
      <PictureGrid label={bt("스튜디오 실습 목록", "Studio practice lessons")} className="mt-5 mb-6">
        {LESSONS.filter((lesson) => lesson.track === "studio").map((lesson) => <LessonTile key={lesson.id} lesson={lesson} store={store} />)}
      </PictureGrid>
      <SiteDisclosure title={bt("실습 과정 안내", "About this course")}>
        <div className="learn-prose">
        <h2>{bt("이번에 제공하는 것", "What is included")}</h2>
        <p>{bt("세 컷 초안과 레이어 분리 실습, 원리 설명, 조절 가능한 도식, 체크리스트와 확인 퀴즈를 제공해요. 스튜디오의 기존 작업을 변경하지 않으며 학습 기록과 실제 작품은 별도로 관리돼요.", "You get three-panel draft and layer practice, explanations, adjustable diagrams, checklists and quizzes. Your existing Studio work is not changed, and learning records are kept apart from your artwork.")}</p>
        <h2>{bt("향후 확장할 과정", "What may come later")}</h2>
        <p>{bt("실제 앱 화면의 도구 하이라이트, 버전별 작업 단계 안내, 예제 프로젝트 불러오기, 3D·브러시 심화 과정과 Remotion 기반 영상 렌더링은 후속 확장 대상이에요. 현재 동작하는 기능으로 표시하거나 자동 실행하지 않아요.", "Tool highlights in the live app, step guides per version, sample projects, advanced 3D and brush courses, and Remotion video rendering are planned extensions. They are not working features today and nothing runs automatically.")}</p>
        </div>
      </SiteDisclosure>
    </>
  );
}

function LearningNotFound() {
  const bt = useBilingual("domains.learn.LearnContent");
  return (
    <section className="learn-empty">
      <h1>{learnStatusText("learn.status.content.pageNotFound", "학습 페이지를 찾을 수 없어요.")}</h1>
      <p>{bt("주소가 변경되었거나 존재하지 않는 강좌예요.", "The address has changed or this lesson does not exist.")}</p>
      <Link className="learn-primary" to="/learn">{bt("강좌 목록으로", "Back to lessons")}</Link>
    </section>
  );
}

export function LearnPage() {
  const bt = useBilingual("domains.learn.LearnContent");
  const store = useLearningProgress();
  const location = useLocation();
  const [confirmReset, setConfirmReset] = useState(false);
  const lesson = LESSONS.find((item) => location.pathname === lessonUrl(item.id));
  const title = lesson?.title
    ?? (location.pathname.startsWith("/learn/glossary")
      ? "웹툰 용어 사전"
      : location.pathname.startsWith("/learn/studio")
        ? "툰스튜디오 실습"
        : "웹툰 제작 강좌");

  useEffect(() => { document.title = `${title} · 툰스튜디오`; }, [title]);

  return (
    <div className="learn-page" lang="ko">
      <a
        className="learn-skip-link sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        href="#learn-main"
        onClick={(event) => {
          const mainEl = document.getElementById("learn-main");
          if (mainEl) {
            event.preventDefault();
            mainEl.focus();
            mainEl.scrollIntoView({ block: "start" });
          }
        }}
      >
        {bt("본문으로 건너뛰기", "Skip to content")}
      </a>
      {store.warning && <p className="learn-caution" role="status">{store.warning}</p>}
      <div id="learn-main" tabIndex={-1}>
        <Routes>
          <Route index element={<Curriculum store={store} />} />
          <Route path="lessons/:lessonId" element={<LessonDetail store={store} />} />
          <Route path="glossary" element={<Glossary store={store} />} />
          <Route path="studio" element={<StudioCourses store={store} />} />
          <Route path="*" element={<LearningNotFound />} />
        </Routes>
      </div>
      <footer className="learn-local-footer">
        <p>{bt("한국어 학습 콘텐츠 · 로그인 없이 이용 가능 · 학습 기록은 현재 브라우저에만 저장돼요.", "Lessons are in Korean · no login needed · records stay in this browser only.")}</p>
        <p>{bt("공식 문서와 공개 교육 자료를 참고해 본문·도식·과제를 새로 작성했어요. 특정 교육 기관의 공식 인증 과정이 아니에요.", "Lessons, diagrams and exercises are newly written from official documents and public teaching material. This is not a certified course of any school.")}</p>
        {confirmReset ? (
          <div className="learn-actions" role="group" aria-label={bt("학습 기록 초기화 확인", "Confirm reset of learning records")}>
            <p>{bt("이 브라우저의 학습 완료 기록·메모·저장한 용어를 모두 지울까요?", "Delete all completed lessons, notes and saved terms in this browser?")}</p>
            <button type="button" onClick={() => { store.reset(); setConfirmReset(false); }}>{bt("모두 지우기", "Delete all")}</button>
            <button type="button" onClick={() => setConfirmReset(false)}>{bt("취소", "Cancel")}</button>
          </div>
        ) : <button type="button" onClick={() => setConfirmReset(true)}>{bt("학습 기록 초기화…", "Reset records…")}</button>}
      </footer>
    </div>
  );
}
