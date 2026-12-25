import { QueryInput } from "@/shared/components/QueryInput";
import { Box, ChevronDown, Download, GraduationCap, Music2, Palette, PanelsTopLeft, PenTool, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  FLOW_CLARITY_BGM_7,
} from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { LearnFilterRow } from "./LearnFilterRow";
import { LearnSceneHead } from "./LearnSceneHead";
import { learningResourceScene } from "./learning-resource-scenes";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { searchYouTubeLearningResources, type YouTubeLearningSearchResponse } from "./learning-resource-client";
import {
  CURATED_LEARNING_RESOURCES,
  LEARNING_RESOURCE_FORMATS,
  LEARNING_RESOURCE_SOURCES,
  LEARNING_ROLES,
  PRODUCTION_STEPS,
  PRODUCTION_STEP_LABELS,
  RESOURCE_FORMAT_LABELS,
  RESOURCE_SOURCE_LABELS,
  ROLE_LABELS,
  filterLearningResources,
  rankLearningResources,
  type LearningResource,
  type LearningRole,
  type ProductionStep,
} from "./learning-resources";
import {
  buildLearningResourcesCsv,
  downloadLearningResourcesCsv,
  parseResourceSkillTrackParam,
  type ResourceSkillTrackId,
} from "./learning-resources-csv";
import { LEARNING_LEVELS, type LearningLevel } from "./learning-paths";
import { learnStatusText } from "./learn-status-i18n";
import "./learning-resources-shelf.css";

const PRACTICE_TRACKS = [
  { id: "storyboard-pacing", role: "story", step: "storyboard", icon: PanelsTopLeft, label: ["스토리·콘티", "Storyboard"] },
  { id: "anatomy-croquis", role: "artist", step: "drawing", icon: PenTool, label: ["인체·선화", "Figure & line"] },
  { id: "bg3d-perspective", role: "artist", step: "background", icon: Box, label: ["배경·투시", "Background"] },
  { id: "color-lighting", role: "artist", step: "color", icon: Palette, label: ["채색·조명", "Color and lighting"] },
] as const satisfies readonly {
  id: ResourceSkillTrackId;
  role: LearningRole;
  step: ProductionStep;
  icon: typeof Box;
  label: readonly [string, string];
}[];

const FILTER_KEYS = ["track", "q", "role", "step", "source", "format", "level", "practice"] as const;
const RESOURCES_HERO = ATELIER_CLARITY_PAGE_HEROES_24["atelier-study-kits"];
const RESOURCES_BGM = FLOW_CLARITY_BGM_7[3];
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const LEVEL_LABELS: Readonly<Record<LearningLevel, readonly [ko: string, en: string]>> = {
  starter: ["입문", "Starter"],
  growing: ["기초", "Basics"],
  advanced: ["완성", "Advanced"],
};

/** learning-resources의 한국어 이름표와 짝을 이루는 영어 이름표. */
const ROLE_LABELS_EN: Readonly<Record<keyof typeof ROLE_LABELS, string>> = {
  artist: "Artist", story: "Writer", assistant: "Assistant", producer: "Producer", educator: "Teacher",
};
const RESOURCE_FORMAT_LABELS_EN: Readonly<Record<keyof typeof RESOURCE_FORMAT_LABELS, string>> = {
  course: "Course", video: "Video", article: "Article", guide: "Guide", worksheet: "Worksheet",
};
const RESOURCE_SOURCE_LABELS_EN: Readonly<Record<keyof typeof RESOURCE_SOURCE_LABELS, string>> = {
  ...RESOURCE_SOURCE_LABELS, kocca: "EduKOCCA",
};
const PRODUCTION_STEP_LABELS_EN: Readonly<Record<keyof typeof PRODUCTION_STEP_LABELS, string>> = {
  story: "Story", character: "Character", storyboard: "Storyboard", drawing: "Drawing", color: "Color", background: "Background",
  lettering: "Dialogue & balloons", "3d": "3D", publish: "Publishing & portfolio", workflow: "Production workflow",
};

function oneOf<T extends string>(value: string | null, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function ResourceAction({ resource }: { readonly resource: LearningResource }) {
  const bt = useBilingual("LearningResourcesPage");
  const label = resource.external ? bt("원문 보기 ↗", "Open source ↗") : bt("강좌 열기 →", "Open lesson →");
  const actionClass =
    "academy-resource-primary inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  if (resource.external) {
    return <a className={actionClass} href={resource.url} target="_blank" rel="noopener noreferrer">{label}</a>;
  }
  return <Link className={actionClass} to={resource.url}>{label}</Link>;
}

function ResourceCard({ resource }: { readonly resource: LearningResource }) {
  const bt = useBilingual("LearningResourcesPage");
  return (
    <article className="academy-resource-card" aria-label={resource.title}>
      <div className="academy-resource-thumbnail" aria-hidden="true">
        <ScenePanel scene={learningResourceScene(resource)} playback="still" decorative />
      </div>
      <div className="academy-resource-card-head">
        <span>{bt(RESOURCE_SOURCE_LABELS[resource.source], RESOURCE_SOURCE_LABELS_EN[resource.source])}</span>
        {resource.verified && <span className="academy-verified">{bt("공식·검증 출처", "Verified source")}</span>}
      </div>
      <div className="academy-resource-meta">
        <span>{bt(RESOURCE_FORMAT_LABELS[resource.format], RESOURCE_FORMAT_LABELS_EN[resource.format])}</span>
        <span>{bt(...LEVEL_LABELS[resource.level])}</span>
        <span>{resource.language === "ko" ? bt("한국어", "Korean") : bt("영어", "English")}</span>
      </div>
      <h2>{resource.title}</h2>
      <p>{resource.summary}</p>
      <details className="academy-resource-details">
        <summary>{bt("제작 단계와 출처", "Production steps and source")}</summary>
        <div className="academy-resource-tags" role="group" aria-label={bt("관련 제작 단계", "Related steps")}>
          {resource.steps.map((step) => <span key={step}>{bt(PRODUCTION_STEP_LABELS[step], PRODUCTION_STEP_LABELS_EN[step])}</span>)}
        </div>
        <p className="academy-resource-provider">{resource.provider} · {resource.rights === "internal" ? bt("자체 콘텐츠", "Original lessons") : bt("외부 사이트 링크", "External link")}</p>
        {resource.note && <p className="academy-resource-note">{resource.note}</p>}
      </details>
      <div className="academy-resource-actions">
        <ResourceAction resource={resource} />
        {resource.practicePath && (
          <a
            className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            href={resource.practicePath}
            target="_blank"
            rel="noopener noreferrer"
          >
            {bt("바로 실습 ↗", "Practice now ↗")}
          </a>
        )}
        {resource.lessonId && resource.external && (
          <Link
            className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            to={`/learn/lessons/${encodeURIComponent(resource.lessonId)}`}
          >
            {bt("관련 자체 강좌 →", "Related lesson →")}
          </Link>
        )}
      </div>
    </article>
  );
}

export function LearningResourcesPage() {
  const bt = useBilingual("LearningResourcesPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [youtubeQuery, setYoutubeQuery] = useState("");
  const [youtubeState, setYoutubeState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [youtubeResult, setYoutubeResult] = useState<YouTubeLearningSearchResponse | null>(null);
  const [bgmOpen, setBgmOpen] = useState(false);

  useEffect(() => { document.title = "강좌·자료 라이브러리 · 툰스튜디오"; }, []);

  const query = (params.get("q") ?? "").slice(0, 200);
  // 과거 링크는 실제 직군·단계에 없는 line-art, coloring 등을 보냈다.
  // 링크의 유효한 필터를 우선하고 나머지는 분야에 맞게 보완한다.
  const rawTrack = params.get("track");
  const preset = rawTrack && rawTrack === parseResourceSkillTrackParam(rawTrack)
    ? PRACTICE_TRACKS.find((item) => item.id === rawTrack) : undefined;
  const roleParam = params.get("role");
  const stepParam = params.get("step");
  const sourceParam = params.get("source");
  const formatParam = params.get("format");
  const levelParam = params.get("level");
  const role = oneOf(roleParam, LEARNING_ROLES) ? roleParam : preset?.role ?? "all";
  const step = oneOf(stepParam, PRODUCTION_STEPS) ? stepParam : preset?.step ?? "all";
  const source = oneOf(sourceParam, LEARNING_RESOURCE_SOURCES) && sourceParam !== "youtube" ? sourceParam : "all";
  const format = oneOf(formatParam, LEARNING_RESOURCE_FORMATS) ? formatParam : "all";
  const level = oneOf(levelParam, LEARNING_LEVELS) ? levelParam : "all";
  const practiceOnly = params.get("practice") === "1";
  const noArea = role === "all" && step === "all";
  const skillTrack = noArea ? PRACTICE_TRACKS[0].id
    : PRACTICE_TRACKS.find((item) => item.role === role && item.step === step)?.id;

  const matches = useMemo(() => {
    const filtered = filterLearningResources(CURATED_LEARNING_RESOURCES, { query, role, source, format, level, step });
    return role === "all" ? filtered : rankLearningResources(filtered, role);
  }, [format, level, query, role, source, step]);
  const visibleResources = practiceOnly ? matches.filter((resource) => resource.practicePath) : matches;
  const showOtherFormats = practiceOnly && matches.length > 0 && !visibleResources.length;
  const internalCount = visibleResources.filter((resource) => !resource.external).length;
  const verifiedExternalCount = visibleResources.filter((resource) => resource.external && resource.verified).length;
  const activeConditions = [role, step, source, format, level].filter((value) => value !== "all").length;
  const practiceReadyCount = visibleResources.filter((resource) => Boolean(resource.practicePath)).length;

  function applyFilters(next: URLSearchParams, replace = false) {
    navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, { replace, state: location.state });
  }
  function setFilter(key: typeof FILTER_KEYS[number], value: string, replace = false) {
    const next = new URLSearchParams(params);
    if (key === "role" || key === "step") {
      next.delete("track");
      if (role !== "all") next.set("role", role);
      if (step !== "all") next.set("step", step);
    }
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    applyFilters(next, replace);
  }
  function resetFilters() {
    const next = new URLSearchParams(params);
    FILTER_KEYS.forEach((key) => next.delete(key));
    applyFilters(next);
  }

  // 나눌 주소에는 거르기 값만 남긴다.
  const publicFilters = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) publicFilters.set(key, value);
  }
  const sharePath = `/learn/resources${publicFilters.size > 0 ? `?${publicFilters.toString()}` : ""}`;

  const handleExportResourcesCsv = () => {
    const csv = buildLearningResourcesCsv(visibleResources);
    downloadLearningResourcesCsv("toonstudio-learning-resources.csv", csv);
  };

  async function searchYouTube(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = youtubeQuery.normalize("NFKC").replace(/\s+/gu, " ").trim().slice(0, 120);
    if (normalized.length < 2) return;
    setYoutubeState("loading");
    setYoutubeResult(null);
    try {
      const result = await searchYouTubeLearningResources(normalized);
      setYoutubeResult(result);
      setYoutubeState("done");
    } catch {
      setYoutubeState("error");
    }
  }

  return (
    <div className="learn-page academy-resources-page" data-own-control-size="" lang="ko">
      <LearnSceneHead
        scene="bookstall"
        title={bt("강좌·자료", "Resources")}
        sharePath={sharePath}
        showProgress
        more={[
          { id: "resources-csv", label: bt("자료 목록 CSV", "Export resources CSV"), icon: Download, onSelect: handleExportResourcesCsv },
          { id: "resources-classroom", label: bt("수업으로 묶기", "Build a class"), icon: GraduationCap, to: "/learn/classroom" },
        ]}
      />

      <AtelierPageVisualHero
          testId="learning-resources-visual-hero"
          imageSrc={RESOURCES_HERO.src}
          imageAlt={bt(RESOURCES_HERO.altKo, RESOURCES_HERO.altEn)}
          eyebrow={bt(RESOURCES_HERO.eyebrowKo, RESOURCES_HERO.eyebrowEn)}
          title={bt(RESOURCES_HERO.titleKo, RESOURCES_HERO.titleEn)}
          subtitle={bt(RESOURCES_HERO.subtitleKo, RESOURCES_HERO.subtitleEn)}
          chips={RESOURCES_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("자료 선별 기준 · 출처 안내", "Resource curation & source policy")}
          disclosureCount={3}
        >
          <p className="m-0">
            {bt(
              "자체 강좌와 공식 검증 교육 자료를 직군·제작 단계별로 정리했으며 외부 자료는 원문 페이지로 연결해요.",
              "Original lessons and verified external education sources are indexed by role and stage; external links open their official originals.",
            )}
          </p>
          <p className="m-0">
            {bt(
              "바로 실습 필터를 켜면 스튜디오 캔버스와 연동되는 연습 자료만 추려 CSV로 보관할 수 있어요.",
              "Enable the practice filter to isolate hands-on Studio exercises and export the filtered list as CSV.",
            )}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              aria-pressed={bgmOpen}
              onClick={() => setBgmOpen((open) => !open)}
              className={`${HERO_MEDIA_BTN_CLASS} ${bgmOpen ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Music2 size={14} aria-hidden="true" />
              <span>{bt(`${RESOURCES_BGM.titleKo} (${RESOURCES_BGM.durationLabel})`, `${RESOURCES_BGM.titleEn} (${RESOURCES_BGM.durationLabel})`)}</span>
            </button>
          </div>
          {bgmOpen ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                {bt(RESOURCES_BGM.titleKo, RESOURCES_BGM.titleEn)} · {bt(RESOURCES_BGM.moodKo, RESOURCES_BGM.moodEn)}
              </p>
              <audio controls preload="none" src={RESOURCES_BGM.src} aria-label={bt(RESOURCES_BGM.titleKo, RESOURCES_BGM.titleEn)} className="w-full">
                <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={isKo ? "ko" : "en"} label={bt("자막", "Captions")} />
              </audio>
            </div>
          ) : null}
      </AtelierPageVisualHero>

      <section className="academy-resource-discovery" aria-labelledby="resource-library-title">
        <h2 className="sr-only" id="resource-library-title">{bt("제작 단계별 학습 자료", "Resources by production step")}</h2>
        <div
          data-own-control-size=""
          data-testid="learn-resources-rea-skilltree-bar"
          role="group"
          aria-label={bt("직무별 학습 자료 찾기", "Find lessons for your work")}
          className="academy-resource-tracks"
        >
          <LearnFilterRow
            label={bt("연습 분야", "Practice area")}
            value={skillTrack || null}
            onChange={(id) => {
              const track = PRACTICE_TRACKS.find((item) => item.id === id);
              if (!track) return;
              const next = new URLSearchParams(params);
              next.set("track", track.id);
              next.set("role", track.role);
              next.set("step", track.step);
              applyFilters(next);
            }}
            options={PRACTICE_TRACKS.map((track) => ({ id: track.id, label: bt(track.label[0], track.label[1]), icon: track.icon, testId: `learn-resources-rea-track-${track.id}` }))}
          />
          <p data-testid="learn-resources-rea-skilltree-status" className="sr-only">
            {noArea ? bt("제작 단계 전체를 둘러보거나 위에서 연습할 분야를 골라 보세요.", "Browse all stages or choose a practice area above.")
              : !skillTrack ? bt("선택한 직군과 제작 단계에 맞춘 자료예요.", "Results match your role and production step.")
              : skillTrack === "storyboard-pacing"
              ? bt("이야기 구성과 컷 연출을 연습할 자료를 보고 있어요.", "Showing resources for story structure and panel direction.")
              : skillTrack === "anatomy-croquis"
                ? bt("인체의 움직임과 선 그리기를 연습할 자료를 보고 있어요.", "Showing resources for figure movement and line drawing.")
                : skillTrack === "bg3d-perspective"
                  ? bt("배경의 구도와 원근을 연습할 자료를 보고 있어요.", "Showing resources for setting composition and perspective.")
                  : bt("색과 빛을 다루는 연습 자료를 보고 있어요.", "Showing resources for working with color and light.")}
          </p>
        </div>
        <div className="academy-resource-filters" role="group" aria-label={bt("자료 검색 및 필터", "Search and filter resources")}>
          <label className="academy-wide-filter" htmlFor="academy-resource-search"><span className="sr-only">{bt("자료 검색", "Search resources")}</span>
            <QueryInput id="academy-resource-search" className="min-h-11" type="search" maxLength={200} value={query} placeholder={bt("예: 액션 콘티, 투시, 채색, 포트폴리오", "e.g. action, perspective, color")} onChange={(event) => setFilter("q", event.currentTarget.value, true)} />
          </label>
        </div>
        <SiteDisclosure
          className="mb-4"
          icon={SlidersHorizontal}
          title={bt("조건", "Filters")}
          badge={activeConditions > 0 ? <span className="learn-tag tabular-nums">{activeConditions}</span> : null}
          defaultOpen={activeConditions > 0 && (!skillTrack || activeConditions > 2)}
        >
        <div className="academy-resource-filters" role="group" aria-label={bt("자세한 조건", "More filters")}>
          <label htmlFor="academy-role-filter">{bt("직군", "Role")}
            <select id="academy-role-filter" className="min-h-11" value={role} onChange={(event) => setFilter("role", event.currentTarget.value)}>
              <option value="all">{bt("모든 직군", "All roles")}</option>
              {LEARNING_ROLES.map((item) => <option key={item} value={item}>{bt(ROLE_LABELS[item], ROLE_LABELS_EN[item])}</option>)}
            </select>
          </label>
          <label htmlFor="academy-step-filter">{bt("제작 단계", "Production step")}
            <select id="academy-step-filter" className="min-h-11" value={step} onChange={(event) => setFilter("step", event.currentTarget.value)}>
              <option value="all">{bt("모든 단계", "All steps")}</option>
              {PRODUCTION_STEPS.map((item) => <option key={item} value={item}>{bt(PRODUCTION_STEP_LABELS[item], PRODUCTION_STEP_LABELS_EN[item])}</option>)}
            </select>
          </label>
          <label htmlFor="academy-source-filter">{bt("출처", "Source")}
            <select id="academy-source-filter" className="min-h-11" value={source} onChange={(event) => setFilter("source", event.currentTarget.value)}>
              <option value="all">{bt("모든 출처", "All sources")}</option>
              {LEARNING_RESOURCE_SOURCES.filter((item) => item !== "youtube").map((item) => <option key={item} value={item}>{bt(RESOURCE_SOURCE_LABELS[item], RESOURCE_SOURCE_LABELS_EN[item])}</option>)}
            </select>
          </label>
          <label htmlFor="academy-format-filter">{bt("형식", "Format")}
            <select id="academy-format-filter" className="min-h-11" value={format} onChange={(event) => setFilter("format", event.currentTarget.value)}>
              <option value="all">{bt("모든 형식", "All formats")}</option>
              {LEARNING_RESOURCE_FORMATS.map((item) => <option key={item} value={item}>{bt(RESOURCE_FORMAT_LABELS[item], RESOURCE_FORMAT_LABELS_EN[item])}</option>)}
            </select>
          </label>
          <label htmlFor="academy-level-filter">{bt("난이도", "Level")}
            <select id="academy-level-filter" className="min-h-11" value={level} onChange={(event) => setFilter("level", event.currentTarget.value)}>
              <option value="all">{bt("모든 난이도", "All levels")}</option>
              {LEARNING_LEVELS.map((item) => <option key={item} value={item}>{bt(...LEVEL_LABELS[item])}</option>)}
            </select>
          </label>
        </div>
        </SiteDisclosure>
        <div className="academy-resource-result-row flex flex-wrap items-center justify-between gap-2">
          <label className="academy-resource-practice">
            <input type="checkbox" checked={practiceOnly} onChange={(event) => setFilter("practice", event.currentTarget.checked ? "1" : "")} />
            {bt("바로 실습할 수 있는 자료만", "With a Studio practice link")}
          </label>
          <p role="status">{bt(`검색 결과 ${visibleResources.length}개`, `${visibleResources.length} results`)}</p>
          <div className="flex flex-wrap items-center gap-2">
            {FILTER_KEYS.some((key) => params.has(key)) && (
              <button
                type="button"
                className="min-h-11 px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onClick={resetFilters}
              >
                {bt("필터 초기화", "Reset filters")}
              </button>
            )}
          </div>
        </div>
        <SurfaceTelemetryAudioHud
          testId="learning-resources-telemetry-hud"
          title={bt("검색 자료 구성 분포", "Resource mix breakdown")}
          summaryBadge={bt(`표시 ${visibleResources.length}개`, `${visibleResources.length} shown`)}
          locale={isKo ? "ko" : "en"}
          className="mb-4"
          segments={[
            { id: "internal", label: bt("자체 강좌", "Original lessons"), value: internalCount, tone: "good" },
            { id: "verified", label: bt("공식·검증 외부", "Verified external"), value: verifiedExternalCount, tone: "accent" },
            { id: "practice", label: bt("실습 연결", "Practice linked"), value: practiceReadyCount, tone: "cool" },
          ]}
        />
        {visibleResources.length > 0
          ? <div className="academy-resource-grid">{visibleResources.map((resource) => <ResourceCard key={resource.id} resource={resource} />)}</div>
          : (
            <div className="learn-empty">
              <h2>{learnStatusText("learn.status.resources.empty", "조건에 맞는 자료가 없어요.")}</h2>
              <p>{showOtherFormats
                ? bt("이 조건에는 실습 링크가 있는 자료가 없어요.", "These results have no direct Studio links.")
                : bt("직군이나 제작 단계 필터를 넓혀 보세요.", "Try a different role or production step.")}</p>
              <button
                type="button"
                className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                onClick={showOtherFormats ? () => setFilter("practice", "") : resetFilters}
              >
                {showOtherFormats
                  ? bt(`이 조건의 자료 ${matches.length}개 보기`, `See all ${matches.length} matching resources`)
                  : bt("전체 자료 보기", "Show all resources")}
              </button>
            </div>
          )}
      </section>

      <details className="group my-5 rounded-2xl border border-line bg-panel px-4 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("공개 영상도 필요할 때만 검색 (YouTube 메타데이터)", "Optional public video search (YouTube metadata)")}</span>
          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <section className="academy-youtube-search border-t border-line/70 pt-4" aria-labelledby="academy-youtube-title">
          <div className="academy-youtube-copy">
            <h2 id="academy-youtube-title">{bt("공개 영상 보조 검색", "Public video metadata search")}</h2>
            <p>{bt("공식 강좌와 구분해 공개 영상 정보만 검색해요(영상·자막은 원문 확인).", "Lists public video metadata separately from official lessons (open source for video/captions).")}</p>
            <form onSubmit={(event) => void searchYouTube(event)}>
              <label htmlFor="academy-youtube-query">{bt("찾고 싶은 기술", "Skill to find")}
                <input id="academy-youtube-query" className="min-h-11" value={youtubeQuery} maxLength={120} placeholder={bt("예: 손 그리기, 액션 연출, 배경 투시", "e.g. drawing hands, action, perspective")} onChange={(event) => setYoutubeQuery(event.currentTarget.value)} />
              </label>
              <button
                type="submit"
                className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                disabled={youtubeQuery.trim().length < 2 || youtubeState === "loading"}
              >
                {youtubeState === "loading" ? learnStatusText("learn.status.resources.searching", "검색 중…") : bt("YouTube에서 찾기", "Search YouTube")}
              </button>
            </form>
          </div>

          <div className="academy-youtube-results" aria-live="polite">
            {youtubeState === "idle" && <p>{bt("검색어를 입력하면 YouTube의 공개 영상 메타데이터를 별도 영역에서 확인할 수 있어요.", "Enter a search to see public YouTube video details here.")}</p>}
            {youtubeState === "error" && <p>{learnStatusText("learn.status.resources.apiUnavailable", "현재 API 검색을 사용할 수 없어요. 잠시 후 다시 시도하거나 YouTube 검색으로 이동하세요.")}</p>}
            {youtubeResult && !youtubeResult.configured && (
              <div className="academy-youtube-fallback">
                <strong>{bt("YouTube API가 아직 연결되지 않았어요.", "The YouTube API is not connected yet.")}</strong>
                <p>{bt("서비스 동작은 유지돼요. API 키를 설정하기 전에는 외부 검색 페이지로 안전하게 연결해요.", "Everything else keeps working. Until an API key is set, we link to the external search page.")}</p>
                <a
                  className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  href={youtubeResult.fallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {bt("YouTube 검색 열기 ↗", "Open YouTube search ↗")}
                </a>
              </div>
            )}
            {youtubeResult?.configured && youtubeResult.items.length === 0 && <p>{learnStatusText("learn.status.resources.youtubeLoadFailed", "검색 결과를 가져오지 못했어요. 검색어를 바꾸거나 직접 YouTube 검색을 열어보세요.")}</p>}
            {youtubeResult?.configured && youtubeResult.items.length > 0 && (
              <div className="academy-youtube-grid">
                {youtubeResult.items.map((video) => (
                  <article key={video.id}>
                    {video.thumbnailUrl && <img src={video.thumbnailUrl} alt="" width={320} height={180} loading="lazy" referrerPolicy="no-referrer" />}
                    <div>
                      <span>{bt("검수 전 외부 영상", "Unreviewed external video")} · {video.channelTitle}</span>
                      <h3>{video.title}</h3>
                      <p>{video.description}</p>
                      <a
                        className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        href={video.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {bt("YouTube에서 보기 ↗", "Watch on YouTube ↗")}
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {youtubeResult && (
              <a
                className="academy-youtube-direct inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                href={youtubeResult.fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {bt("YouTube 전체 검색 결과 ↗", "All YouTube results ↗")}
              </a>
            )}
          </div>
        </section>
      </details>

    </div>
  );
}
