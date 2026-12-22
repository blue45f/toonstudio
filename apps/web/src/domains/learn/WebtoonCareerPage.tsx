import { Download, Headphones, Link2, Play, Search, X } from "lucide-react";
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
import { copyText } from "@/shared/lib/copy-text";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import {
  MotionIllustration,
  type MotionIllustrationName,
} from "@/shared/motion-assets";
import { LearningReferenceLayout } from "./LearningReferenceLayout";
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

const heroSecondaryLinkClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-on-scrim/40 px-4 py-2 text-sm font-bold text-on-scrim hover:bg-on-scrim/10";

const ROLE_ILLUSTRATIONS: Readonly<Record<string, MotionIllustrationName>> = {
  creator: "hero-silhouette",
  story: "speech-bubble",
  storyboard: "storyboard",
  "line-art": "pen-tool",
  background: "perspective-grid",
  color: "color-palette",
  lettering: "thought-bubble",
  producer: "rocket",
} as const;

const ROLE_ILLUSTRATION_FALLBACK: MotionIllustrationName = "sparkles";

const ROLE_GOALS: readonly EducationGoal[] = ["debut", "story", "art", "production", "pd"];
const CAREER_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["webtoon-career"];
const CAREER_BGM = FLOW_ATELIER_BGM_6[5];
const CAREER_AUDIO_GUIDE = NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3[2];
const CAREER_INFOGRAPHIC = NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3[2];

function buildCaptionVtt(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:08.000\n${title} — ${note}\n`)}`;
}

export function WebtoonCareerPage() {
  useDocumentTitle("웹툰 진로·직무 안내 · 툰스튜디오");
  const [searchParams, setSearchParams] = useSearchParams();
  const [goalFilter, setGoalFilter] = useState<CareerGoalFilter>(() =>
    parseCareerGoalFilterParam(searchParams.get("goal")),
  );
  const [query, setQuery] = useState(() => (searchParams.get("q") ?? "").slice(0, 80));
  const [copiedCareerUrl, setCopiedCareerUrl] = useState(false);
  const [showGuideAudio, setShowGuideAudio] = useState(false);
  const [showBgmAudio, setShowBgmAudio] = useState(false);

  const selectGoalFilter = (nextGoal: CareerGoalFilter) => {
    setGoalFilter(nextGoal);
    setCopiedCareerUrl(false);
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
    setCopiedCareerUrl(false);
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
      ]
        .join(" ")
        .toLocaleLowerCase("ko-KR");
      return haystack.includes(q);
    });
  }, [goalFilter, query]);

  const handleCopyCareerUrl = async () => {
    const suffix = searchParams.toString();
    const ok = await copyText(`${window.location.origin}/learn/careers${suffix ? `?${suffix}` : ""}`);
    setCopiedCareerUrl(ok);
  };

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
      eyebrow="웹툰 직업 지도"
      title="작가 한 명이 아니라, 한 편을 만드는 역할들"
      intro="웹툰 제작 핵심 8개 직무를 업무·역량·포트폴리오 증거와 연결했어요(현장에 따라 겸직·명칭 차이 가능)."
      actions={(
        <>
          <a className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:bg-accent-2" href="#career-roles">
            직무 살펴보기
          </a>
          <Link className={heroSecondaryLinkClass} to="/learn/process">제작 과정 보기</Link>
          <Link className={heroSecondaryLinkClass} to="/ecosystem/education">관련 교육 찾기</Link>
        </>
      )}
      heroArt={{
        src: "/brand/hero/careers-studio-team.webp",
        srcSet: "/brand/hero/careers-studio-team-800.webp 800w, /brand/hero/careers-studio-team-1280.webp 1280w, /brand/hero/careers-studio-team.webp 1920w",
        sizes: "(min-width: 80rem) 76rem, 100vw",
        alt: "노을 지는 작업실에서 글·콘티·선화·배경·채색을 나눠 맡은 창작자들이 한 편을 함께 만드는 콘셉트 아트",
        width: 1920,
        height: 1280,
        caption: "한 편은 글·연출·선화·배경·채색·운영, 여러 역할의 손을 거쳐 완성돼요.",
      }}
    >
      <AtelierPageVisualHero
        testId="webtoon-career-visual-hero"
        imageSrc={CAREER_HERO.src}
        imageAlt={CAREER_HERO.altKo}
        eyebrow={CAREER_HERO.eyebrowKo}
        title={CAREER_HERO.titleKo}
        subtitle={CAREER_HERO.subtitleKo}
        chips={CAREER_HERO.chips.map((chip) => ({ label: chip.labelKo, value: chip.valueKo }))}
        disclosureLabel="직무 탐색 기준 · 오디오 브리핑"
        disclosureCount={3}
      >
        <p id="career-use-title" className="m-0 font-semibold text-fg">
          직무명보다 내가 반복해서 잘하고 싶은 일을 먼저 찾으세요. 포트폴리오는 결과물의 양보다 맡은 문제·판단·수정 과정을 설명할 수 있는지가 중요해요.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">1. 업무 확인</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">글·연출·그림·운영 중 에너지를 오래 쓸 수 있는 일을 골라요.</p>
          </article>
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">2. 작은 결과물</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">완성 작품만이 아니라 과정과 판단이 보이는 자료를 남겨요.</p>
          </article>
          <article className="rounded-xl border border-line bg-card p-3.5">
            <strong className="text-fg">3. 교육 목적 설정</strong>
            <p className="mt-1.5 mb-0 text-xs leading-5 text-fg-2">입시·데뷔·PD·작화 등 목표가 정해지면 교육기관 비교가 쉬워져요.</p>
          </article>
        </div>
        <div className="grid gap-3 border-t border-line/70 pt-3 md:grid-cols-2">
          {CAREER_AUDIO_GUIDE ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                  <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{CAREER_AUDIO_GUIDE.titleKo}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-fg-3 tabular-nums">2:00</span>
              </div>
              <button
                type="button"
                aria-pressed={showGuideAudio}
                onClick={() => setShowGuideAudio((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {showGuideAudio ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showGuideAudio ? "브리핑 닫기" : "커리어 브리핑 듣기"}</span>
              </button>
              {showGuideAudio ? (
                <audio controls preload="none" src={CAREER_AUDIO_GUIDE.src} aria-label={CAREER_AUDIO_GUIDE.titleKo} className="w-full">
                  <track kind="captions" src={CAREER_AUDIO_GUIDE.captionsSrc} srcLang="ko" label="한국어 자막" default />
                </audio>
              ) : null}
            </div>
          ) : null}
          {CAREER_BGM ? (
            <div className="grid gap-2 rounded-xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                  <Headphones size={14} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{CAREER_BGM.titleKo}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-fg-3 tabular-nums">{CAREER_BGM.durationLabel}</span>
              </div>
              <button
                type="button"
                aria-pressed={showBgmAudio}
                onClick={() => setShowBgmAudio((prev) => !prev)}
                className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {showBgmAudio ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{showBgmAudio ? "BGM 닫기" : "작업 BGM 듣기"}</span>
              </button>
              {showBgmAudio ? (
                <audio controls preload="none" src={CAREER_BGM.src} aria-label={CAREER_BGM.titleKo} className="w-full">
                  <track kind="captions" src={buildCaptionVtt(CAREER_BGM.titleKo, CAREER_BGM.moodKo)} srcLang="ko" label="연주곡 자막" />
                </audio>
              ) : null}
            </div>
          ) : null}
        </div>
        {CAREER_INFOGRAPHIC ? (
          <figure className="m-0 grid gap-1.5 rounded-xl border border-line bg-card p-2.5">
            <img
              src={CAREER_INFOGRAPHIC.src}
              alt={CAREER_INFOGRAPHIC.titleKo}
              width={CAREER_INFOGRAPHIC.width}
              height={CAREER_INFOGRAPHIC.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="text-[11px] text-fg-3">{CAREER_INFOGRAPHIC.titleKo}</figcaption>
          </figure>
        ) : null}
      </AtelierPageVisualHero>

      <section id="career-roles" className="scroll-mt-24" aria-labelledby="career-roles-title">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="career-roles-title" className="mt-2 break-keep text-3xl font-bold">웹툰 제작 직무 8가지</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyCareerUrl()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-accent"
            >
              <Link2 className="size-4" aria-hidden="true" />
              {copiedCareerUrl ? "직무 안내 주소 복사됨" : "직무 안내 주소 복사"}
            </button>
            <button
              type="button"
              onClick={handleExportCareerCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 hover:border-accent hover:text-accent"
            >
              <Download className="size-4" aria-hidden="true" />
              웹툰 직무·역량 CSV
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4">
          <div role="group" aria-label="직무 목표 필터" className="flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={goalFilter === "all"}
              onClick={() => selectGoalFilter("all")}
              className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors ${
                goalFilter === "all" ? "border-accent bg-accent text-on-accent" : "border-line bg-canvas text-fg-2 hover:text-fg"
              }`}
            >
              전체 직무
            </button>
            {ROLE_GOALS.map((goal) => (
              <button
                key={goal}
                type="button"
                aria-pressed={goalFilter === goal}
                onClick={() => selectGoalFilter(goal)}
                className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors ${
                  goalFilter === goal ? "border-accent bg-accent text-on-accent" : "border-line bg-canvas text-fg-2 hover:text-fg"
                }`}
              >
                {EDUCATION_GOAL_LABELS[goal]}
              </button>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-canvas px-3 text-sm text-fg-3">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="sr-only">직무·역량 검색</span>
            <input
              type="search"
              maxLength={80}
              value={query}
              onChange={(event) => updateQuery(event.currentTarget.value)}
              placeholder="직무, 업무, 역량 검색"
              className="min-h-11 bg-transparent text-sm text-fg outline-none"
            />
          </label>
        </div>

        <SurfaceTelemetryAudioHud
          testId="webtoon-career-telemetry-hud"
          title="직무 목표별 역할 분포"
          summaryBadge={`표시 ${visibleRoles.length}/${WEBTOON_CAREER_ROLES.length}개`}
          locale="ko"
          className="mt-4"
          segments={[
            { id: "debut", label: "연재·데뷔", value: debutCount, unit: "개", tone: "good" },
            { id: "story", label: "스토리·콘티", value: storyCount, unit: "개", tone: "accent" },
            { id: "art", label: "작화·배경·채색", value: artCount, unit: "개", tone: "cool" },
            { id: "prod", label: "제작·PD", value: prodPdCount, unit: "개", tone: "warn" },
          ]}
        />

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {visibleRoles.map((role, index) => (
            <article key={role.id} className="flex flex-col overflow-hidden rounded-3xl border border-line bg-panel">
              <div className="relative flex items-center justify-between gap-4 bg-accent-soft/25 px-6 py-5 sm:px-7">
                <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-on-accent">
                  ROLE {String(index + 1).padStart(2, "0")}
                </span>
                <MotionIllustration
                  name={ROLE_ILLUSTRATIONS[role.id] ?? ROLE_ILLUSTRATION_FALLBACK}
                  size="md"
                  animated={false}
                  className="opacity-95"
                />
              </div>
              <div className="flex flex-1 flex-col p-6 sm:p-7">
                <div className="flex items-start justify-between gap-4">
                  <h3 className="break-keep text-2xl font-bold">{role.title}</h3>
                  <span className="shrink-0 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">{EDUCATION_GOAL_LABELS[role.educationGoal]}</span>
                </div>
                <p className="mt-4 leading-7 text-fg-2">{role.summary}</p>

                <div className="mt-6 grid gap-4 border-t border-line/60 pt-5 sm:grid-cols-2">
                  <div>
                    <h4 className="font-bold">주요 업무</h4>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-fg-2">
                      {role.responsibilities.map((item) => <li key={item}>• {item}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-bold">필요 역량</h4>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-fg-2">
                      {role.skills.map((item) => <li key={item}>• {item}</li>)}
                    </ul>
                  </div>
                </div>

                <div className="mt-4 rounded-2xl bg-accent-soft p-4">
                  <h4 className="font-bold text-accent">포트폴리오에서 보여줄 것</h4>
                  <ul className="mt-3 space-y-2 text-sm leading-6 text-fg-2">
                    {role.portfolioEvidence.map((item) => <li key={item}>• {item}</li>)}
                  </ul>
                </div>

                <div className="mt-5">
                  <p className="text-sm font-semibold text-fg-2">연결되는 제작 단계</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {role.processStepIds.map((stepId) => (
                      <Link key={stepId} className="inline-flex min-h-11 items-center rounded-full border border-line bg-raised px-3.5 text-xs font-semibold hover:border-accent hover:text-accent" to={`/learn/process#step-${stepId}`}>
                        {processStepTitle(stepId)}
                      </Link>
                    ))}
                  </div>
                </div>

                <div className="mt-auto pt-6">
                  <Link className="inline-flex min-h-11 items-center justify-center rounded-xl border border-accent px-4 py-2 text-sm font-bold text-accent hover:bg-accent-soft" to={`/learn/education?goal=${role.educationGoal}`}>
                    {EDUCATION_GOAL_LABELS[role.educationGoal]} 관련 교육 찾기 →
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
        {visibleRoles.length === 0 && (
          <p className="mt-6 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-2">
            선택한 조건에 일치하는 직무가 없어요. 검색어나 목표 필터를 넓혀 보세요.
          </p>
        )}
      </section>

      <details className="rounded-3xl border border-line bg-panel p-5 sm:p-6">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
          <h2 id="career-collaboration-title" className="text-lg font-bold sm:text-xl">스토리 작가와 그림 작가가 다르다면 반드시 합의할 것</h2>
          <span className="shrink-0 text-xs font-semibold text-fg-3">4대 협업 합의 기준</span>
        </summary>
        <div className="mt-5 grid gap-4 border-t border-line/70 pt-5 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["인계 기준", "시나리오·콘티·작화 중 어느 상태에서 다음 담당자에게 넘길지"],
            ["수정 권한", "대사·컷·캐릭터·배경을 누가 어디까지 바꿀 수 있는지"],
            ["완료 정의", "검수 체크리스트와 최종 승인자를 누구로 둘지"],
            ["파일 규칙", "레이어 이름·버전·원본·내보내기 파일을 어떻게 관리할지"],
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
