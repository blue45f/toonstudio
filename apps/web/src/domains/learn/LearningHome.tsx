import {
  Archive,
  ArrowRight,
  BookOpen,
  ChevronDown,
  GraduationCap,
  History,
  Library,
  PenLine,
  PenTool,
  Play,
  Route,
  Telescope,
  type LucideIcon,
} from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { SiteLinkCard } from "@/domains/legal/public/site-link-card";
import { SiteRail } from "@/domains/legal/public/site-rail";
import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useShowMore } from "@/domains/legal/public/site-show-more";
import { useSiteTabAnchors, useSiteTabs } from "@/domains/legal/public/site-tabs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PageIntro } from "@/shared/components/page-intro";
import { RevealOnScroll } from "@/shared/components/reveal-on-scroll";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { useT } from "@/shared/lib/i18n";
import { defineBilingualText, useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { LEARN_CURRICULUM_ROADMAP_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";

import { LESSONS, TERMS } from "./learning-content";
import { lessonArt } from "./lesson-art";
import { CreatorAudioGuideDeck } from "./CreatorAudioGuideDeck";
import { LearningBottleneckSprintBar } from "./LearningBottleneckSprintBar";
import { PathCard, SkillCard } from "./LearningHomeCards";
import { LearningFeaturedLesson } from "./LearningFeaturedLesson";
import { LEVEL_LABELS, STATUS_LABELS } from "./learning-home-constants";
import { LearningLibrarySection, LearningPlanDisclosure } from "./LearningHomePanels";
import { LearningProcessStudy } from "./LearningProcessStudy";
import { LearningRoadmapVisualGrid, LearningVisualProgressHeader } from "./LearningVisualProgressHeader";
import { LearnUnderlineTabs, type LearnUnderlineTabItem } from "./LearnUnderlineTabs";
import { LearnSceneHead } from "./LearnSceneHead";
import { LearnSceneHome } from "./LearnSceneHome";
import { isLearnSceneHome, LEARN_LIBRARY_FILTER_KEYS } from "./learn-home-mode";
import { learnStatusText } from "./learn-status-i18n";
import { matchesSearch } from "./learning-model";
import { learningPathTintStyle } from "./learning-path-tints";
import {
  LEARNING_LEVELS,
  LEARNING_PATHS,
  SKILLS,
  SKILL_IDS,
  buildSessionPlan,
  getLessonMeta,
  getLessonState,
  getPathLessons,
  getPathStats,
  getSkillProgress,
  recommendLearningPath,
  type LearningLevel,
  type SkillId,
} from "./learning-paths";
import { loadLearningProfile, saveLearningProfile, type LearningProfile } from "./learning-profile";
import { useLearningProgress } from "./use-learning-progress";

import "./learning-hub.css";
import "./learning-home-classroom.css";

const LazySentencePractice = lazyRetry(
  () => import("./SentencePractice").then((m) => ({ default: m.SentencePractice })),
  "SentencePractice",
);
const PRACTICE_LABEL = defineBilingualText("learnHome", "sentencePractice", "문장 연습 · 글쓰기, 읽기, 타자, 빈칸 퀴즈", "Sentence practice · Write, read, type and complete the blanks");
const PRACTICE_OPENING = defineBilingualText("learnHome", "sentencePracticeOpening", "문장 연습을 여는 중…", "Opening sentence practice…");

const LazyCreatorMentorChatPanel = lazyRetry(
  () => import("@/domains/creator-mentor-chat/public/creator-mentor-chat-panel").then((m) => ({ default: m.CreatorMentorChatPanel })),
  "CreatorMentorChatPanel",
);

const NEXT_TOOLS_LABEL = defineBilingualText("learnHome", "nextTools", "배운 것을 자료와 작업으로 잇기", "Continue with references and practice");
const AUDIO_GUIDES_LABEL = defineBilingualText("learnHome", "audioGuides", "오디오 브리핑 · 연출 영상 스터디", "Creator audio briefings & motion studies");
const AUDIO_GUIDES_BADGE = defineBilingualText("learnHome", "audioGuidesBadge", "오디오 6 · 영상 5", "6 audio · 5 clips");
const SINGLE_LESSON_NOTE = defineBilingualText("learnHome", "singleLesson", "오늘은 이 강좌 하나에 집중해 보세요.", "Focus on this one lesson today.");
const CHANGE_GOAL_LABEL = defineBilingualText("learnHome", "changeGoal", "다른 목표로 배우기", "Choose another learning goal");

const lessonUrl = (id: string) => `/learn/lessons/${encodeURIComponent(id)}`;
const lessonUrlInPath = (id: string, pathId: string) => `${lessonUrl(id)}?from=${encodeURIComponent(pathId)}`;
const pathUrl = (id: string) => `/learn/paths/${encodeURIComponent(id)}`;

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

function updateSearchParam(params: URLSearchParams, key: string, value: string) {
  const updated = new URLSearchParams(params);
  if (!value || value === "all" || (key === "sort" && value === "recommended")) updated.delete(key);
  else updated.set(key, value);
  return updated;
}

type LearnHubTab = "today" | "paths" | "library" | "skills";
const LEARN_HUB_TABS: readonly LearnHubTab[] = ["today", "paths", "library", "skills"];
const LEARN_TAB_PREFIX = "learn-hub";
const LIBRARY_PAGE_SIZE = 6;
const LIBRARY_FILTER_KEYS = LEARN_LIBRARY_FILTER_KEYS;
const LEARN_HASH_TABS: Readonly<Record<string, LearnHubTab>> = {
  "#learn-plan": "today",
  "#learning-paths": "paths",
  "#learn-library": "library",
};

const LEARN_NEXT_STEPS: readonly { href: string; icon: LucideIcon; title: string; description: string }[] = [
  { href: "/research", icon: Telescope, title: "리서치 데스크에서 자료 찾기", description: "배운 장면에 필요한 레퍼런스·3D 재료·폰트를 출처와 함께 모아요." },
  { href: "/learn/direction", icon: Play, title: "연출 실험실에서 장면 움직이기", description: "샷·앵글·컷 간격·색을 바꾸며 14개 연출 실습을 이어가요." },
  { href: "/learn/studio", icon: PenTool, title: "작업 화면에서 직접 해보기", description: "기존 작업을 바꾸지 않는 툰스튜디오 실습으로 이어져요." },
  { href: "/learn/resources", icon: Library, title: "외부 강좌·공식 자료 찾기", description: "에듀코카·WEBTOON Academy 등 공식 자료를 직군별로 봐요." },
  { href: "/learn/classroom", icon: GraduationCap, title: "교육기관용 Classroom", description: "주차별 커리큘럼에 강좌·자료·실습 과제를 묶어요." },
  { href: "/learn/glossary", icon: BookOpen, title: "용어 사전", description: `한국어·영문·다른 이름으로 핵심 용어 ${TERMS.length}개를 찾고 저장해요.` },
  { href: "/learn/records", icon: Archive, title: "학습 기록 백업·복원", description: "이 브라우저의 완료 기록과 메모를 파일로 지켜요." },
];

type LearnDomainPigment = "draw" | "3d" | "character" | "market" | "collab";

const LEARN_PATH_DOMAIN_MAP: Readonly<Record<string, LearnDomainPigment>> = {
  "first-three-panels": "draw",
  "story-direction": "character",
  "visual-finish": "draw",
  "studio-quickstart": "market",
  "publish-ready": "collab",
  "episode-production": "collab",
  "character-consistency-path": "character",
  "review-and-finish": "market",
  "serial-operations": "collab",
  "collaboration-production": "collab",
  "classroom-teaching": "3d",
  "advanced-craft": "3d",
};

function learnPathDomain(pathId: string): LearnDomainPigment {
  return LEARN_PATH_DOMAIN_MAP[pathId] ?? "draw";
}

export function LearningHome() {
  useBilingualI18nRevision();
  const t = useT();
  const store = useLearningProgress();
  const [params, setParams] = useSearchParams();
  const { pathname, search, hash } = useLocation();
  const [profile, setProfile] = useState<LearningProfile>(() => loadLearningProfile(browserStorage()));
  const [profileWarning, setProfileWarning] = useState("");
  const [confirmReset, setConfirmReset] = useState(hash === "#learn-reset");
  const [mentorChatOpen, setMentorChatOpen] = useState(hash === "#learn-mentor");
  const [practiceMounted, setPracticeMounted] = useState(hash === "#learn-practice");
  const [planOpen, setPlanOpen] = useState(hash === "#learn-plan");

  useEffect(() => { document.title = "배우기 · 툰스튜디오"; }, []);

  const hasLibraryFilters = LIBRARY_FILTER_KEYS.some((key) => params.has(key));
  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({
    ids: LEARN_HUB_TABS,
    fallback: hasLibraryFilters ? "library" : "today",
    param: "view",
    // 맨 /learn 은 장면 첫 화면이라, 허브 안에서 기본 탭을 골라도 ?view=를 남겨 허브에 머문다.
    serializeFallback: true,
  });

  const recommendedPath = recommendLearningPath(profile.goal, profile.level);
  const recommendedStats = getPathStats(recommendedPath, store.progress);
  const sessionLessons = buildSessionPlan(recommendedPath, store.progress, profile.sessionMinutes);
  const nextLesson = sessionLessons[0] ?? LESSONS[0]!;
  const nextLessonState = getLessonState(store.progress, nextLesson.id);
  const completedCount = LESSONS.filter((lesson) => getLessonState(store.progress, lesson.id) === "completed").length;
  const overallPercent = Math.round((completedCount / Math.max(LESSONS.length, 1)) * 100);
  const skillProgress = getSkillProgress(store.progress);
  const maxSkillTotal = Math.max(1, ...skillProgress.map((entry) => entry.total));

  const query = (params.get("q") ?? "").slice(0, 200);
  const rawTrack = params.get("track") ?? "all";
  const track = rawTrack === "foundation" || rawTrack === "studio" ? rawTrack : "all";
  const rawLevel = params.get("level") ?? "all";
  const level = LEARNING_LEVELS.includes(rawLevel as LearningLevel) ? (rawLevel as LearningLevel) : "all";
  const rawDuration = params.get("duration") ?? "all";
  const duration = ["quick", "standard", "deep"].includes(rawDuration) ? rawDuration : "all";
  const rawStatus = params.get("status") ?? "all";
  const status = ["not-started", "in-progress", "completed"].includes(rawStatus) ? rawStatus : "all";
  const rawSkill = params.get("skill") ?? "all";
  const skill = SKILL_IDS.includes(rawSkill as SkillId) ? (rawSkill as SkillId) : "all";
  const rawSort = params.get("sort") ?? "recommended";
  const sort = ["sequence", "shortest"].includes(rawSort) ? rawSort : "recommended";
  const secondaryFilterCount = [duration, status, skill].filter((value) => value !== "all").length + (sort !== "recommended" ? 1 : 0);

  const recommendedRank = new Map(recommendedPath.lessonIds.map((id, index) => [id, index]));
  const filteredLessons = LESSONS.filter((lesson) => {
    const meta = getLessonMeta(lesson.id);
    const lessonState = getLessonState(store.progress, lesson.id);
    const termNames = lesson.terms.map((termId) => TERMS.find((term) => term.id === termId)?.name ?? termId);
    const durationMatches = duration === "all"
      || (duration === "quick" && lesson.minutes <= 12)
      || (duration === "standard" && lesson.minutes >= 13 && lesson.minutes <= 16)
      || (duration === "deep" && lesson.minutes >= 17);
    return (track === "all" || lesson.track === track)
      && (level === "all" || meta.level === level)
      && durationMatches
      && (status === "all" || lessonState === status)
      && (skill === "all" || meta.skills.includes(skill))
      && matchesSearch(query, [lesson.title, lesson.summary, meta.outcome, ...termNames]);
  });
  filteredLessons.sort((left, right) => {
    if (sort === "shortest") return left.minutes - right.minutes || LESSONS.indexOf(left) - LESSONS.indexOf(right);
    if (sort === "sequence") return LESSONS.indexOf(left) - LESSONS.indexOf(right);
    return (recommendedRank.get(left.id) ?? 100) - (recommendedRank.get(right.id) ?? 100) || LESSONS.indexOf(left) - LESSONS.indexOf(right);
  });
  const filterKey = [query, track, level, duration, status, skill, sort].join("|");
  const library = useShowMore(filteredLessons.length, LIBRARY_PAGE_SIZE, filterKey);
  const { openAnchor, revealAnchor } = useSiteTabAnchors(LEARN_HASH_TABS, activeTab, selectTab);

  function updateProfile(next: LearningProfile) {
    setProfile(next);
    setProfileWarning(saveLearningProfile(browserStorage(), next) ? "" : learnStatusText("learn.status.home.profileSaveFailed", "학습 목표를 기기에 저장하지 못했어요. 현재 화면에서는 계속 사용할 수 있어요."));
  }
  function setFilter(key: string, value: string, replace = false) {
    setParams(updateSearchParam(params, key, value), { replace });
  }
  function resetFilters() {
    const kept = new URLSearchParams();
    const view = params.get("view");
    if (view) kept.set("view", view);
    setParams(kept);
  }
  function browseSkill(skillId: SkillId) {
    const updated = updateSearchParam(params, "skill", skillId);
    updated.set("view", "library");
    setParams(updated);
    revealAnchor("#learn-library");
  }
  function editPlan() {
    setPlanOpen(true);
    openAnchor("#learn-plan");
  }

  if (isLearnSceneHome(pathname, search, hash)) {
    return (
      <LearnSceneHome
        store={store}
        nextLesson={nextLesson}
        nextState={nextLessonState}
        nextHref={lessonUrlInPath(nextLesson.id, recommendedPath.id)}
        pathLessons={getPathLessons(recommendedPath)}
        lessonHref={(lesson) => lessonUrlInPath(lesson.id, recommendedPath.id)}
      />
    );
  }

  const hubTabs: readonly LearnUnderlineTabItem<LearnHubTab>[] = [
    { id: "today", label: "오늘의 학습" },
    { id: "paths", label: "학습 경로", count: LEARNING_PATHS.length },
    { id: "library", label: "전체 강좌", count: LESSONS.length },
    { id: "skills", label: "역량 지도" },
  ];

  return (
    <PageIntro variant="chapter" className="learn-page learn-home-page" lang="ko">
      <a
        className="learn-skip-link sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        href={`#${LEARN_TAB_PREFIX}`}
      >
        학습 영역으로 건너뛰기
      </a>
      {store.warning && <p className="learn-caution" role="status">{store.warning}</p>}

      <header className="learn-classroom-heading">
        <div>
          <h1>{recommendedPath.title}</h1>
        </div>
      </header>

      <div className="mb-6">
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-webtoon-process.webp"
          imageAlt="스케치에서 선화와 채색으로 이어지는 웹툰 제작 작업대 일러스트"
          title="콘티부터 연재까지 한눈에"
          subtitle="로그인 없이 오늘 한 강좌부터 바로 실습해요."
          disclosureLabel="학습 홈 이용 안내"
          disclosureCount={2}
          chips={[
            { label: "추천 경로", value: `${recommendedStats.completed}/${recommendedStats.total}` },
            { label: "학습 경로", value: `${LEARNING_PATHS.length}개` },
            { label: "전체 완료", value: `${overallPercent}%` },
          ]}
        >
          <p className="m-0">추천 학습 경로를 기준으로 오늘 이어갈 강좌를 제안해요.</p>
          <p className="m-0">로그인 없이 시작할 수 있고 기록은 이 브라우저에 저장돼요.</p>
        </AtelierPageVisualHero>
      </div>

      <section id={LEARN_TAB_PREFIX} className="learn-hub-tabs" aria-label="학습 영역">
        <LearnUnderlineTabs tabs={hubTabs} value={activeTab} onChange={selectTab} label="학습 영역" idPrefix={LEARN_TAB_PREFIX} />

        <SiteTabPanel idPrefix={LEARN_TAB_PREFIX} id="today" active={activeTab === "today"} mounted={isMounted("today")} className="learn-hub-panel">
          <div className={activeTab === "today" ? "ink-cascade" : undefined}>
            <section className="learn-classroom-session" aria-labelledby="learn-session-title">
              <LearningFeaturedLesson
                key={nextLesson.id}
                lesson={nextLesson}
                status={nextLessonState}
                href={lessonUrlInPath(nextLesson.id, recommendedPath.id)}
                pathHref={pathUrl(recommendedPath.id)}
              />

              <details className="learn-library-details border-b border-line">
                <summary><span>{t(CHANGE_GOAL_LABEL)}</span><ChevronDown size={15} aria-hidden="true" /></summary>
                <LearningBottleneckSprintBar profile={profile} progress={store.progress} onUpdateProfile={updateProfile} />
              </details>

              <LearningVisualProgressHeader
                overallPercent={overallPercent}
                completedCount={completedCount}
                totalLessons={LESSONS.length}
                bookmarkCount={store.progress.bookmarks.length}
                sessionMinutes={sessionLessons.reduce((sum, lesson) => sum + lesson.minutes, 0)}
                roadmapTracks={LEARN_CURRICULUM_ROADMAP_TRACKS}
              />

              <div className="learn-session-heading">
                <div>
                  <h3 className="tabular-nums">{profile.sessionMinutes}분 안에 이어갈 학습</h3>
                </div>
                <button type="button" className="learn-secondary" aria-expanded={planOpen} aria-controls="learn-plan" onClick={editPlan}>학습 설정 바꾸기</button>
              </div>
              <details className="learn-classroom-roadmap" data-learn-disclosure="next-sessions">
                <summary className="learn-roadmap-summary min-h-11 [word-break:keep-all]">
                  <span>다음 이어갈 강좌 순서</span>
                  <span className="learn-disclosure-badge tabular-nums">
                    {sessionLessons.length > 1 ? `${sessionLessons.length - 1}개 강좌` : "오늘 1강좌"}
                  </span>
                </summary>
                <div className="pb-3 pt-1">
                  <p className="learn-small mb-2 tabular-nums">{recommendedStats.completed === recommendedStats.total ? "경로를 완료해 복습 강좌를 제안해요" : `추천 경로의 남은 시간 약 ${recommendedStats.remainingMinutes}분`}</p>
                  {sessionLessons.length > 1 ? (
                    <ol className="learn-session-list" start={2}>
                      {sessionLessons.slice(1).map((lesson, index) => {
                        const state = getLessonState(store.progress, lesson.id);
                        return (
                          <li key={lesson.id}>
                            <span className="learn-session-number tabular-nums">{index + 2}</span>
                            <div><span className="tabular-nums">{STATUS_LABELS[state]} · 약 {lesson.minutes}분</span><h3>{lesson.title}</h3><p>{getLessonMeta(lesson.id).outcome}</p></div>
                            <Link className="ink-arrow" to={lessonUrlInPath(lesson.id, recommendedPath.id)}>{state === "completed" ? "복습" : state === "in-progress" ? "계속" : "시작"}<ArrowRight size={14} aria-hidden="true" /></Link>
                          </li>
                        );
                      })}
                    </ol>
                  ) : <p className="learn-session-focus-note">{t(SINGLE_LESSON_NOTE)}</p>}
                </div>
              </details>
            </section>

            <LearningPlanDisclosure
              open={planOpen}
              onToggle={setPlanOpen}
              profile={profile}
              profileWarning={profileWarning}
              recommendedPath={recommendedPath}
              totalMinutes={recommendedStats.totalMinutes}
              onUpdateProfile={updateProfile}
            />
          </div>
        </SiteTabPanel>

        <SiteTabPanel idPrefix={LEARN_TAB_PREFIX} id="paths" active={activeTab === "paths"} mounted={isMounted("paths")} className="learn-hub-panel">
          <div className={activeTab === "paths" ? "ink-cascade" : undefined}>
            <RevealOnScroll>
              <section id="learning-paths" aria-labelledby="learning-paths-title">
                <div className="learn-section-heading">
                  <h2 id="learning-paths-title">목표까지 길을 잃지 않는 학습 경로</h2>
                </div>
                <SiteRail label="학습 경로 목록" className={activeTab === "paths" ? "learn-path-rail ink-cascade" : "learn-path-rail"} columns="sm:grid-cols-2 xl:grid-cols-3">
                  {LEARNING_PATHS.map((path) => <PathCard key={path.id} path={path} store={store} recommended={path.id === recommendedPath.id} />)}
                </SiteRail>
              </section>
            </RevealOnScroll>
            <details className="learn-classroom-roadmap mt-6" data-learn-disclosure="paths-guide">
              <summary className="learn-roadmap-summary min-h-11 [word-break:keep-all]">
                <span>장면 제작 흐름 참고</span>
                <span className="learn-disclosure-badge">안내</span>
              </summary>
              <div className="grid gap-3 pb-4 pt-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                <p className="m-0 font-semibold text-accent">단계별 커리큘럼</p>
                <p className="m-0">강좌를 건너뛰어도 막지 않으며, 필요한 부분만 골라 학습할 수 있어요.</p>
                <RevealOnScroll variant="fade"><LearningProcessStudy /></RevealOnScroll>
              </div>
            </details>
          </div>
        </SiteTabPanel>

        <SiteTabPanel idPrefix={LEARN_TAB_PREFIX} id="library" active={activeTab === "library"} mounted={isMounted("library")} className="learn-hub-panel">
          <div className={activeTab === "library" ? "ink-cascade" : undefined}>
            <RevealOnScroll>
              <LearningLibrarySection
                active={activeTab === "library"}
                query={query}
                track={track}
                level={level}
                duration={duration}
                status={status}
                skill={skill}
                sort={sort}
                secondaryFilterCount={secondaryFilterCount}
                hasLibraryFilters={hasLibraryFilters}
                filterKey={filterKey}
                filteredLessons={filteredLessons}
                visibleCount={library.visible}
                remainingCount={library.remaining}
                emptyTitle={learnStatusText("learn.status.home.coursesEmpty", "조건에 맞는 강좌가 없어요.")}
                store={store}
                onSetFilter={setFilter}
                onResetFilters={resetFilters}
                onShowMore={() => library.showMore()}
              />
            </RevealOnScroll>
          </div>
        </SiteTabPanel>

        <SiteTabPanel idPrefix={LEARN_TAB_PREFIX} id="skills" active={activeTab === "skills"} mounted={isMounted("skills")} className="learn-hub-panel">
          <div className={activeTab === "skills" ? "ink-cascade" : undefined}>
            <RevealOnScroll>
              <section className="learn-skill-section" aria-labelledby="learn-skills-title">
                <div className="learn-section-heading">
                  <div><p className="learn-eyebrow">역량 분포</p><h2 id="learn-skills-title">완료한 강좌로 보는 나의 제작 경험</h2></div>
                  <p className="learn-small">숙련도 평가가 아니라 관련 강좌의 완료 비율이에요.</p>
                </div>
                <div className={activeTab === "skills" ? "learn-skill-grid ink-cascade" : "learn-skill-grid"}>
                  {skillProgress.map((item, idx) => <SkillCard key={item.id} skill={item} index={idx} maxTotal={maxSkillTotal} store={store} onBrowse={browseSkill} />)}
                </div>
              </section>
            </RevealOnScroll>
          </div>
        </SiteTabPanel>
      </section>

      <details id="learn-roadmap" className="learn-classroom-roadmap" data-learn-disclosure="roadmap" open={hash === "#learn-roadmap" || undefined}>
        <summary className="learn-roadmap-summary">
          <span>학습 경로 · 강좌·자료</span>
          <span className="learn-disclosure-badge tabular-nums" data-learn-disclosure-badge="roadmap">
            {LEARN_CURRICULUM_ROADMAP_TRACKS.length}개 트랙 · 완료 {completedCount}/{LESSONS.length}
          </span>
        </summary>
        <section aria-label="직무·스킬트리별 실전 커리큘럼 로드맵" data-testid="learn-rea-curriculum-roadmap" className="mb-6 pt-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="learn-kicker">직무별 실전 스킬트리</p>
              <h2 className="mt-1 text-base font-semibold text-fg [word-break:keep-all]">4대 실전 스킬트리 로드맵</h2>
            </div>
            <span className="rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">스튜디오 즉시 실습 연동</span>
          </div>
          <LearningRoadmapVisualGrid tracks={LEARN_CURRICULUM_ROADMAP_TRACKS} />
        </section>
        <SiteArtSurfaceSpotlight cardId="nb-learn-academy" compact className="mt-6 pb-4" />
      </details>

      <details
        id="learn-practice"
        className="learn-classroom-roadmap"
        open={hash === "#learn-practice" || undefined}
        onToggle={(event) => { if (event.currentTarget.open) setPracticeMounted(true); }}
      >
        <summary className="learn-roadmap-summary min-h-11 [word-break:keep-all]" onClick={() => setPracticeMounted(true)}>
          {t(PRACTICE_LABEL)}
        </summary>
        {practiceMounted && (
          <Suspense fallback={<p role="status">{t(PRACTICE_OPENING)}</p>}>
            <LazySentencePractice />
          </Suspense>
        )}
      </details>

      <details
        id="learn-mentor"
        data-testid="learning-home-mentor-chat-disclosure"
        className="learn-classroom-roadmap"
        open={hash === "#learn-mentor" || undefined}
        onToggle={(event) => {
          if (event.currentTarget.open) setMentorChatOpen(true);
        }}
      >
        <summary
          onClick={() => setMentorChatOpen(true)}
          className="learn-roadmap-summary min-h-11 [word-break:keep-all]"
        >
          <span>5인 창작 멘토 대화 · 막힌 장면 점검</span>
          <span className="learn-disclosure-badge tabular-nums">5인 멘토</span>
        </summary>
        {mentorChatOpen ? (
          <div className="pt-3">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{learnStatusText("learn.status.home.mentorChatOpening", "창작 멘토 대화실을 여는 중…")}</p>}>
              <LazyCreatorMentorChatPanel />
            </Suspense>
          </div>
        ) : null}
      </details>

      <details
        id="learn-audio-guides"
        className="learn-classroom-roadmap"
        data-testid="learn-audio-guides-disclosure"
        open={hash === "#learn-audio-guides" || undefined}
      >
        <summary className="learn-roadmap-summary min-h-11 [word-break:keep-all]">
          <span>{t(AUDIO_GUIDES_LABEL)}</span>
          <span className="learn-disclosure-badge tabular-nums">{t(AUDIO_GUIDES_BADGE)}</span>
        </summary>
        <div className="pb-4 pt-3">
          <CreatorAudioGuideDeck />
        </div>
      </details>

      <details className="learn-classroom-roadmap" data-learn-disclosure="next-steps">
        <summary data-disclosure-count={`${LEARN_NEXT_STEPS.length}개 연결`}>{t(NEXT_TOOLS_LABEL)}</summary>
        <RevealOnScroll variant="fade">
          <section className="learn-next-steps pt-2" aria-labelledby="learn-next-steps-title">
            <div className="learn-section-heading">
              <div><p className="learn-eyebrow">다음 단계</p><h2 id="learn-next-steps-title">배운 것을 자료와 작업으로 잇기</h2></div>
              <p className="learn-small">학습 → 자료 찾기 → 실제 작업 순서로 이어져요</p>
            </div>
            <SiteRail label="학습 다음 단계" columns="sm:grid-cols-2 xl:grid-cols-3">
              {LEARN_NEXT_STEPS.map((step) => (
                <SiteLinkCard key={step.href} href={step.href === "/learn/resources" ? `/learn/resources?role=${profile.role}` : step.href} icon={step.icon} title={step.title} description={step.description} cta="열기" className="w-full" />
              ))}
            </SiteRail>
          </section>
        </RevealOnScroll>
      </details>

      <footer id="learn-reset" className="learn-local-footer">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="학습 기록 보관 안내">
          <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">무로그인 · 브라우저 로컬 저장</span>
          <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-medium text-fg-2 [word-break:keep-all]">자기주도 점검 기록(비공인)</span>
        </div>
        {confirmReset ? (
          <div className="learn-actions" role="group" aria-label="학습 기록 초기화 확인">
            <p>이 브라우저의 학습 완료 기록·메모·저장한 용어를 모두 지울까요?</p>
            <button type="button" onClick={() => { store.reset(); setConfirmReset(false); }}>모두 지우기</button>
            <button type="button" onClick={() => setConfirmReset(false)}>취소</button>
          </div>
        ) : <button type="button" onClick={() => setConfirmReset(true)}>학습 기록 초기화…</button>}
      </footer>
    </PageIntro>
  );
}

/** 경로 상세의 영어 이름표. 한국어 원문은 learning-home-constants와 SKILLS가 갖는다. */
const LEVEL_LABELS_EN: Readonly<Record<keyof typeof LEVEL_LABELS, string>> = { starter: "Starting out", growing: "After the basics", advanced: "Finishing & publishing" };
const STATUS_LABELS_EN: Readonly<Record<keyof typeof STATUS_LABELS, string>> = { "not-started": "Not started", "in-progress": "In progress", completed: "Done" };
const SKILL_LABELS_EN: Readonly<Record<(typeof SKILL_IDS)[number], string>> = {
  story: "Story design", direction: "Panel direction", drawing: "Drawing", color: "Color", lettering: "Dialogue & balloons", workflow: "Workflow",
};

export function LearningPathPage({ pathId }: { readonly pathId: string }) {
  const bt = useBilingual("LearningPathPage");
  const store = useLearningProgress();
  const path = LEARNING_PATHS.find((candidate) => candidate.id === pathId);
  const lessons = path ? getPathLessons(path) : [];
  const stats = path ? getPathStats(path, store.progress) : null;
  const nextLesson = lessons.find((lesson) => getLessonState(store.progress, lesson.id) !== "completed") ?? lessons[0];

  useEffect(() => { document.title = `${path?.title ?? "학습 경로"} · 툰스튜디오`; }, [path?.title]);

  if (!path || !stats || !nextLesson) {
    return (
      <div className="learn-page learn-path-page" lang="ko">
        <section className="learn-empty">
          <h1>{learnStatusText("learn.status.home.pathNotFound", "학습 경로를 찾을 수 없어요.")}</h1>
          <p>{bt("주소가 변경되었거나 존재하지 않는 경로예요.", "The address has changed or this path does not exist.")}</p>
          <Link className="learn-primary" to="/learn#learning-paths">{bt("학습 경로 보기", "See learning paths")}</Link>
        </section>
      </div>
    );
  }

  return (
    <div
      className="learn-page learn-path-page"
      data-learn-domain={learnPathDomain(path.id)}
      lang="ko"
      style={learningPathTintStyle(path.id)}
    >
      {store.warning && <p className="learn-caution" role="status">{store.warning}</p>}
      <LearnSceneHead
        scene="lesson"
        title={path.title}
        action={stats.completed === stats.total
          ? { label: bt("회차 만들기", "Create an episode"), icon: PenLine, to: "/create" }
          : { label: stats.completed ? bt("이어서 배우기", "Continue") : bt("시작", "Start"), icon: Play, to: lessonUrlInPath(nextLesson.id, path.id) }}
        more={[
          { id: "path-all", label: bt("모든 학습 경로", "All learning paths"), icon: Route, to: "/learn#learning-paths" },
          { id: "path-library", label: bt("전체 강좌 보기", "All lessons"), icon: BookOpen, to: "/learn#learn-library" },
          { id: "path-records", label: bt("내 학습 기록 보기", "My records"), icon: History, to: "/learn/records" },
        ]}
      >
        <span className="learn-path-cuts" role="progressbar" aria-label={bt(`${path.title} 완료율`, `${path.title} progress`)} aria-valuemin={0} aria-valuemax={stats.total} aria-valuenow={stats.completed}>
          {lessons.map((lesson) => <span key={lesson.id} data-state={getLessonState(store.progress, lesson.id)} />)}
        </span>
      </LearnSceneHead>
      <PageExtra>
        <section className="grid gap-1.5 text-sm leading-6 text-fg-2" aria-label={bt("경로 진행 현황", "Path progress")}>
          <p>{path.summary}</p>
          <p><strong className="text-fg">{bt("경로 결과물", "You will make")}</strong> {path.outcome}</p>
          <p className="tabular-nums">{bt(
            `${LEVEL_LABELS[path.level]} · 완료 ${stats.completed}/${stats.total} · ${stats.percent}% · 총 약 ${stats.totalMinutes}분 · 남은 강좌 약 ${stats.remainingMinutes}분`,
            `${LEVEL_LABELS_EN[path.level]} · ${stats.completed}/${stats.total} done · ${stats.percent}% · about ${stats.totalMinutes} min in total · ${stats.remainingMinutes} min left`,
          )}</p>
          <dl className="grid gap-3">
            {lessons.map((lesson) => (
              <div key={lesson.id}>
                <dt className="font-semibold text-fg">{lesson.title}</dt>
                <dd>{lesson.summary}</dd>
              </div>
            ))}
          </dl>
        </section>
      </PageExtra>

      <div className="learn-path-detail-layout">
        <section aria-labelledby="learn-path-course-title">
          <h2 id="learn-path-course-title" className="sr-only">{bt("결과물을 쌓는 순서", "Lessons in order")}</h2>
          <ol className="learn-path-course-list ink-cascade">
            {lessons.map((lesson, index) => {
              const meta = getLessonMeta(lesson.id);
              const state = getLessonState(store.progress, lesson.id);
              const stepAction = state === "completed" ? bt("복습", "Review") : state === "in-progress" ? bt("계속", "Continue") : bt("시작", "Start");
              return (
                <li
                  key={lesson.id}
                  className={`is-${state}${stats.completed < stats.total && lesson.id === nextLesson.id ? " is-current" : ""}`}
                  aria-current={stats.completed < stats.total && lesson.id === nextLesson.id ? "step" : undefined}
                >
                  <Link
                    className="learn-path-lesson ink-arrow"
                    aria-label={`${lesson.title} ${stepAction}`}
                    aria-describedby={`lesson-info-${lesson.id} lesson-outcome-${lesson.id}`}
                    to={lessonUrlInPath(lesson.id, path.id)}
                  >
                    <span className="learn-path-step" aria-hidden="true">
                      <img src={lessonArt(lesson)} width={80} height={80} alt="" loading="lazy" decoding="async" />
                      <span className="tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                    </span>
                    <div className="learn-path-lesson__copy">
                      <div className="learn-path-lesson__line">
                        <span className="tabular-nums" id={`lesson-info-${lesson.id}`}>
                          {state !== "not-started" && `${bt(STATUS_LABELS[state], STATUS_LABELS_EN[state])} · `}
                          {bt(`약 ${lesson.minutes}분`, `${lesson.minutes} min`)} · {bt(LEVEL_LABELS[meta.level], LEVEL_LABELS_EN[meta.level])}
                        </span>
                        <span className="learn-path-lesson__action">{stepAction}<ArrowRight size={16} aria-hidden="true" /></span>
                      </div>
                      <h3>{lesson.title}</h3>
                      <p id={`lesson-outcome-${lesson.id}`}><span className="sr-only">{bt("결과물", "Outcome")} </span>{meta.outcome}</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
        <aside className="learn-path-side">
          <section><h2>{bt("다루는 역량", "Skills")}</h2><div className="learn-card-skills">{[...new Set(lessons.flatMap((lesson) => getLessonMeta(lesson.id).skills))].map((skillId) => <span key={skillId}>{bt(SKILLS.find((skill) => skill.id === skillId)?.label ?? skillId, SKILL_LABELS_EN[skillId])}</span>)}</div></section>
        </aside>
      </div>

      <details className="group mt-6 rounded-2xl border border-line bg-panel px-4 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("경로 이용 안내 · 로컬 저장", "About this path · saved locally")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="grid gap-3 border-t border-line py-3 text-xs leading-relaxed text-fg-2">
          <p className="m-0"><strong className="text-fg">{bt("완료 조건:", "To finish:")}</strong> {bt("각 강좌의 실습 체크리스트와 확인 퀴즈예요.", "complete each lesson's practice checklist and quiz.")}</p>
          <p className="m-0"><strong className="text-fg">{bt("기억할 점:", "Good to know:")}</strong> {bt("경로는 권장 순서예요. 이미 아는 강좌는 건너뛰고, 필요한 강좌만 골라 학습해도 기록은 정상적으로 저장돼요.", "the order is a suggestion. Skip lessons you already know and pick what you need. Your records are still saved.")}</p>
          <p className="m-0"><strong className="text-fg">{bt("결과물 중심 학습:", "Learning by making:")}</strong> {bt("각 강좌의 체크리스트는 스스로 작업을 검수하기 위한 도구예요. 자동 채점이나 작품 품질 인증으로 사용하지 않아요.", "checklists help you review your own work. They are not automatic grading or a quality certificate.")}</p>
          <p className="m-0"><strong className="text-fg">{bt("로컬 저장:", "Saved locally:")}</strong> {bt("학습 경로와 진행률은 현재 브라우저에서 계산돼요. 계정·다른 기기로 자동 동기화되지 않아요.", "paths and progress are worked out in this browser. They do not sync to your account or other devices.")}</p>
        </div>
      </details>
    </div>
  );
}
