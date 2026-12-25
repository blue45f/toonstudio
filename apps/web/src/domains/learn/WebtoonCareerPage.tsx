import { ChevronDown, Download, GraduationCap, Headphones, Play, Search, Workflow, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
  NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3,
} from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { LearnFilterMenu } from "./LearnFilterMenu";
import { LearnSceneHead } from "./LearnSceneHead";
import { LearningReferenceLayout } from "./LearningReferenceLayout";
import { careerRoleArt } from "./lesson-art";
import {
  EDUCATION_GOAL_LABELS,
  WEBTOON_CAREER_ROLES,
  processStepTitle,
  type EducationGoal,
} from "./learning-reference-data";
import {
  buildWebtoonCareerRolesCsv,
  downloadWebtoonCareerCsv,
  parseCareerGoalFilterParam,
  type CareerGoalFilter,
} from "./webtoon-career-csv";


const GOAL_SCENES: Partial<Record<EducationGoal, SceneId>> = { debut: "podium", story: "story", art: "color", production: "crew", pd: "calendar" };
const ROLE_GOALS: readonly EducationGoal[] = ["debut", "story", "art", "production", "pd"];
const EDUCATION_GOAL_LABELS_EN: Readonly<Record<EducationGoal, string>> = {
  entrance: "Admission", debut: "Debut", portfolio: "Portfolio", hobby: "Hobby & basics", pd: "Producer",
  story: "Story", art: "Art", production: "Production",
};
const ROLE_TITLES_EN: Readonly<Record<string, string>> = {
  creator: "Webtoon creator", story: "Story writer", storyboard: "Storyboard artist", "line-art": "Line artist",
  background: "Background artist", color: "Color & finishing artist", lettering: "Letterer & editor", producer: "Webtoon producer",
};
const CAREER_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["webtoon-career"];
const CAREER_BGM = FLOW_ATELIER_BGM_6[5];
const CAREER_AUDIO_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[2];
const CAREER_INFOGRAPHIC = NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3[2];

function buildCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:08.000\n${title} — ${note}\n`)}`;
}

export function WebtoonCareerPage() {
  const bt = useBilingual("WebtoonCareerPage");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const goalLabel = (goal: EducationGoal) => bt(EDUCATION_GOAL_LABELS[goal], EDUCATION_GOAL_LABELS_EN[goal]);
  useDocumentTitle("웹툰 진로·직무 안내 · 툰스튜디오");
  const [searchParams, setSearchParams] = useSearchParams();
  const [goalFilter, setGoalFilter] = useState<CareerGoalFilter>(() =>
    parseCareerGoalFilterParam(searchParams.get("goal")),
  );
  const [query, setQuery] = useState(() => (searchParams.get("q") ?? "").slice(0, 80));
  const [showGuideAudio, setShowGuideAudio] = useState(false);
  const [showBgmAudio, setShowBgmAudio] = useState(false);

  const selectGoalFilter = (nextGoal: CareerGoalFilter) => {
    setGoalFilter(nextGoal);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextGoal === "all") next.delete("goal");
        else next.set("goal", nextGoal);
        return next;
      },
      { replace: true },
    );
  };

  const updateQuery = (nextQuery: string) => {
    const trimmed = nextQuery.slice(0, 80);
    setQuery(trimmed);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!trimmed.trim()) next.delete("q");
        else next.set("q", trimmed);
        return next;
      },
      { replace: true },
    );
  };

  const visibleRoles = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("ko-KR");
    return WEBTOON_CAREER_ROLES.filter((role) => {
      if (goalFilter !== "all" && role.educationGoal !== goalFilter) return false;
      if (!q) return true;
      const haystack = [
        role.title,
        role.summary,
        ...role.responsibilities,
        ...role.skills,
        ...role.portfolioEvidence,
        ...(isKo ? [] : [ROLE_TITLES_EN[role.id] ?? "", EDUCATION_GOAL_LABELS_EN[role.educationGoal]]),
      ]
        .join(" ")
        .toLocaleLowerCase("ko-KR");
      return haystack.includes(q);
    });
  }, [goalFilter, isKo, query]);

  const handleExportCareerCsv = () => {
    const csv = buildWebtoonCareerRolesCsv(visibleRoles);
    downloadWebtoonCareerCsv("toonstudio-webtoon-careers.csv", csv);
  };

  const debutCount = visibleRoles.filter((role) => role.educationGoal === "debut").length;
  const storyCount = visibleRoles.filter((role) => role.educationGoal === "story").length;
  const artCount = visibleRoles.filter((role) => role.educationGoal === "art").length;
  const prodPdCount = visibleRoles.filter((role) => role.educationGoal === "production" || role.educationGoal === "pd").length;

  return (
    <LearningReferenceLayout
      title={bt("웹툰 직무", "Webtoon roles")}
      head={(
        <LearnSceneHead
          scene="relay"
          title={bt("웹툰 직무", "Webtoon roles")}
          titleId="career-roles-title"
          action={{ label: bt("교육 찾기", "Find courses"), icon: GraduationCap, to: "/ecosystem/education" }}
          showProgress
          more={[
            { id: "career-process", label: bt("제작 과정 보기", "Production process"), icon: Workflow, to: "/learn/process" },
            { id: "career-csv", label: bt("웹툰 직무·역량 CSV", "Roles & skills CSV"), icon: Download, onSelect: handleExportCareerCsv },
          ]}
        />
      )}
      intro={bt("웹툰 제작 핵심 8개 직무를 업무·역량·포트폴리오 증거와 연결했어요(현장에 따라 겸직·명칭 차이 가능).", "Eight core webtoon roles with their tasks, skills and portfolio evidence (names and duties can overlap between teams).")}
      art={{
        src: "/brand/hero/careers-studio-team.webp",
        srcSet: "/brand/hero/careers-studio-team-800.webp 800w, /brand/hero/careers-studio-team-1280.webp 1280w, /brand/hero/careers-studio-team.webp 1920w",
        sizes: "(min-width: 80rem) 76rem, 100vw",
        alt: bt("노을 지는 작업실에서 글·콘티·선화·배경·채색을 나눠 맡은 창작자들이 한 편을 함께 만드는 콘셉트 아트", "Concept art of creators sharing writing, storyboards, line art, backgrounds and color in a studio at sunset"),
        width: 1920,
        height: 1280,
        caption: bt("한 편은 글·연출·선화·배경·채색·운영, 여러 역할의 손을 거쳐 완성돼요.", "One episode passes through many hands: writing, direction, line art, backgrounds, color and operations."),
      }}
    >
      <AtelierPageVisualHero
        testId="webtoon-career-visual-hero"
        imageSrc={CAREER_HERO.src}
        imageAlt={bt(CAREER_HERO.altKo, CAREER_HERO.altEn)}
        eyebrow={bt(CAREER_HERO.eyebrowKo, CAREER_HERO.eyebrowEn)}
        title={bt(CAREER_HERO.titleKo, CAREER_HERO.titleEn)}
        subtitle={bt(CAREER_HERO.subtitleKo, CAREER_HERO.subtitleEn)}
        chips={CAREER_HERO.chips.map((chip) => ({ label: bt(chip.labelKo, chip.labelEn), value: bt(chip.valueKo, chip.valueEn) }))}
        disclosureLabel={bt("직무 탐색 기준 · 오디오 브리핑", "How to explore roles · audio briefing")}
        disclosureCount={3}
      >
        <p id="career-use-title" className="m-0 font-semibold text-fg [word-break:keep-all]">
          {bt("직무명보다 내가 반복해서 잘하고 싶은 일을 먼저 찾으세요. 포트폴리오는 결과물의 양보다 맡은 문제·판단·수정 과정을 설명할 수 있는지가 중요해요.", "Look for work you want to do well again and again before a job title. In a portfolio, explaining the problem, your decisions and your revisions matters more than volume.")}
        </p>
        <div className="grid gap-3 md:grid-cols-3 [word-break:keep-all]">
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">{bt("1. 업무 확인", "1. Check the work")}</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">{bt("글·연출·그림·운영 중 에너지를 오래 쓸 수 있는 일을 골라요.", "Pick the work that keeps your energy up: writing, direction, art or operations.")}</p>
          </article>
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">{bt("2. 작은 결과물", "2. Make something small")}</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">{bt("완성 작품만이 아니라 과정과 판단이 보이는 자료를 남겨요.", "Keep material that shows your process and decisions, not only finished work.")}</p>
          </article>
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">{bt("3. 교육 목적 설정", "3. Set a study goal")}</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">{bt("입시·데뷔·PD·작화 등 목표가 정해지면 교육기관 비교가 쉬워져요.", "Schools are easier to compare once you know your goal, such as admission, debut, producing or art.")}</p>
          </article>
        </div>
        <div className="grid gap-3 border-t border-line/70 pt-3 md:grid-cols-2">
          {CAREER_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                  <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{bt(CAREER_AUDIO_GUIDE.titleKo, CAREER_AUDIO_GUIDE.titleEn)}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-fg-3 tabular-nums">2:00</span>
              </div>
              <button
                type="button"
                aria-pressed={showGuideAudio}
                onClick={() => setShowGuideAudio((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
              >
                {showGuideAudio ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showGuideAudio ? bt("브리핑 닫기", "Close briefing") : bt("커리어 브리핑 듣기", "Play career briefing")}</span>
              </button>
              {showGuideAudio ? (
                <audio controls preload="none" src={CAREER_AUDIO_GUIDE.src} aria-label={bt(CAREER_AUDIO_GUIDE.titleKo, CAREER_AUDIO_GUIDE.titleEn)} className="w-full">
                  <track kind="captions" src={CAREER_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
                </audio>
              ) : null}
            </div>
          ) : null}
          {CAREER_BGM ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg [word-break:keep-all]">
                  <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn)}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-fg-3 tabular-nums">{CAREER_BGM.durationLabel}</span>
              </div>
              <button
                type="button"
                aria-pressed={showBgmAudio}
                onClick={() => setShowBgmAudio((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
              >
                {showBgmAudio ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showBgmAudio ? bt("BGM 닫기", "Close BGM") : bt("작업 BGM 듣기", "Play work BGM")}</span>
              </button>
              {showBgmAudio ? (
                <audio controls preload="none" src={CAREER_BGM.src} aria-label={bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn)} className="w-full">
                  <track kind="captions" src={buildCaptionVtt(bt(CAREER_BGM.titleKo, CAREER_BGM.titleEn), bt(CAREER_BGM.moodKo, CAREER_BGM.moodEn))} srcLang={isKo ? "ko" : "en"} label={bt("연주곡 자막", "Music captions")} />
                </audio>
              ) : null}
            </div>
          ) : null}
        </div>
        {CAREER_INFOGRAPHIC ? (
          <figure className="m-0 grid gap-1.5 rounded-xl border border-line bg-card p-2.5">
            <img
              src={CAREER_INFOGRAPHIC.src}
              alt={bt(CAREER_INFOGRAPHIC.titleKo, CAREER_INFOGRAPHIC.titleEn)}
              width={CAREER_INFOGRAPHIC.width}
              height={CAREER_INFOGRAPHIC.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="text-xs text-fg-3 [word-break:keep-all]">{bt(CAREER_INFOGRAPHIC.titleKo, CAREER_INFOGRAPHIC.titleEn)}</figcaption>
          </figure>
        ) : null}
      </AtelierPageVisualHero>

      <section id="career-roles" className="scroll-mt-24" aria-labelledby="career-roles-title">
        <div className="learn-filter-bar">
          <LearnFilterMenu
            label={bt("직무 목표 필터", "Filter roles by goal")}
            value={goalFilter}
            onChange={selectGoalFilter}
            options={[{ id: "all", label: bt("전체", "All") }, ...ROLE_GOALS.map((goal) => ({ id: goal, label: goalLabel(goal), scene: GOAL_SCENES[goal] }))]}
          />
          <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm text-fg-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">{bt("직무·역량 검색", "Search roles and skills")}</span>
            <input
              type="search"
              maxLength={80}
              value={query}
              onChange={(event) => updateQuery(event.currentTarget.value)}
              placeholder={bt("직무, 업무, 역량 검색", "Search roles")}
              className="min-h-11 w-full min-w-0 bg-transparent text-sm text-fg outline-none"
            />
          </label>
        </div>

        <SurfaceTelemetryAudioHud
          testId="webtoon-career-telemetry-hud"
          title={bt("직무 목표별 역할 분포", "Roles by goal")}
          summaryBadge={bt(`표시 ${visibleRoles.length}/${WEBTOON_CAREER_ROLES.length}개`, `${visibleRoles.length}/${WEBTOON_CAREER_ROLES.length} shown`)}
          locale={isKo ? "ko" : "en"}
          className="mt-4"
          segments={[
            { id: "debut", label: bt("연재·데뷔", "Debut"), value: debutCount, unit: isKo ? "개" : undefined, tone: "good" },
            { id: "story", label: bt("스토리·콘티", "Story & storyboard"), value: storyCount, unit: isKo ? "개" : undefined, tone: "accent" },
            { id: "art", label: bt("작화·배경·채색", "Art, background & color"), value: artCount, unit: isKo ? "개" : undefined, tone: "cool" },
            { id: "prod", label: bt("제작·PD", "Production & PD"), value: prodPdCount, unit: isKo ? "개" : undefined, tone: "warn" },
          ]}
        />

        <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
          {visibleRoles.map((role) => (
            <article key={role.id} aria-labelledby={`career-${role.id}`}>
              <details className="group rounded-2xl border border-line bg-panel" open={query.trim().length > 0}>
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-4 rounded-2xl p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                  <img src={careerRoleArt(role.id)} alt="" width={480} height={480} loading="lazy" decoding="async" className="size-20 shrink-0 rounded-xl object-cover" />
                  <h3 id={`career-${role.id}`} className="min-w-0 flex-1 text-lg font-bold [word-break:keep-all]">{bt(role.title, ROLE_TITLES_EN[role.id] ?? role.title)}</h3>
                  <span className="shrink-0 text-sm font-semibold text-accent [word-break:keep-all]">{goalLabel(role.educationGoal)}</span>
                  <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-accent transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="border-t border-line p-4 sm:p-6 [word-break:keep-all]">
                  <p className="leading-7 text-fg-2 [word-break:keep-all]">{role.summary}</p>
                  <div className="mt-5 grid gap-5 sm:grid-cols-2">
                    {([[bt("주요 업무", "Main tasks"), role.responsibilities], [bt("필요 역량", "Skills"), role.skills], [bt("포트폴리오에서 보여줄 것", "Show in your portfolio"), role.portfolioEvidence]] as const).map(([heading, items]) => (
                      <div key={heading}>
                        <h4 className="font-bold [word-break:keep-all]">{heading}</h4>
                        <ul className="mt-2 space-y-1.5 text-sm leading-6 text-fg-2">
                          {items.map((item) => <li key={item}>• {item}</li>)}
                        </ul>
                      </div>
                    ))}
                    <div>
                      <h4 className="font-bold [word-break:keep-all]">{bt("연결되는 제작 단계", "Related production steps")}</h4>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {role.processStepIds.map((stepId) => (
                          <Link key={stepId} className="inline-flex min-h-11 items-center rounded-full border border-line bg-raised px-3.5 text-xs font-semibold hover:border-accent hover:text-accent [word-break:keep-all]" to={`/learn/process#step-${stepId}`}>
                            {processStepTitle(stepId)}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </div>
                  <Link className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl border border-accent px-4 py-2 text-sm font-bold text-accent hover:bg-accent-soft [word-break:keep-all]" to={`/learn/education?goal=${role.educationGoal}`}>
                    {bt(`${EDUCATION_GOAL_LABELS[role.educationGoal]} 관련 교육 찾기 →`, `Find ${EDUCATION_GOAL_LABELS_EN[role.educationGoal].toLowerCase()} courses →`)}
                  </Link>
                </div>
              </details>
            </article>
          ))}
        </div>
        {visibleRoles.length === 0 && (
          <p className="mt-6 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-2 [word-break:keep-all]">
            {bt("선택한 조건에 일치하는 직무가 없어요. 검색어나 목표 필터를 넓혀 보세요.", "No roles match. Try a broader search or another goal.")}
          </p>
        )}
      </section>

      <details className="rounded-3xl border border-line bg-panel p-5 sm:p-6 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <h2 id="career-collaboration-title" className="text-base font-bold sm:text-lg [word-break:keep-all]">{bt("글·그림 작가가 다를 때 합의할 것", "What writers and artists should agree on")}</h2>
          <span className="shrink-0 text-xs font-semibold tabular-nums text-fg-3">4</span>
        </summary>
        <div className="mt-5 grid gap-4 border-t border-line/70 pt-5 md:grid-cols-2 lg:grid-cols-4">
          {[
            [bt("인계 기준", "Handoff point"), bt("시나리오·콘티·작화 중 어느 상태에서 다음 담당자에게 넘길지", "At which state the script, storyboard or art goes to the next person")],
            [bt("수정 권한", "Edit rights"), bt("대사·컷·캐릭터·배경을 누가 어디까지 바꿀 수 있는지", "Who may change dialogue, panels, characters and backgrounds, and how far")],
            [bt("완료 정의", "Definition of done"), bt("검수 체크리스트와 최종 승인자를 누구로 둘지", "Which review checklist you use and who gives final approval")],
            [bt("파일 규칙", "File rules"), bt("레이어 이름·버전·원본·내보내기 파일을 어떻게 관리할지", "How you manage layer names, versions, originals and exports")],
          ].map(([title, description]) => (
            <article key={title} className="rounded-2xl border border-line bg-canvas p-4">
              <h3 className="font-bold">{title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-fg-2">{description}</p>
            </article>
          ))}
        </div>
      </details>
    </LearningReferenceLayout>
  );
}
