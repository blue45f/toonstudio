import { ArrowUpRight, BookOpen, Check, ChevronDown, Compass, FileSpreadsheet, Film, Headphones, Link2, Play, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { CreatorEcosystemLayout } from "./CreatorEcosystemLayout";
import { buildEducationDirectoryCsv, parseEducationKindParam } from "./education-directory-csv";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PAGE_EXTRAS_PANEL } from "@/shared/components/scene/page-extras-host";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { copyText } from "@/shared/lib/copy-text";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";


const SCOPE = "domains.creator-ecosystem.EducationHubPage";
const EDUCATION_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["education-hub"];
const CAREER_VIDEO_GUIDE = NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find(
  (video) => video.id === "nbvid-community-career",
);
const ECOSYSTEM_AUDIO_GUIDE = NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find(
  (guide) => guide.id === "guide-ecosystem-research-fandom",
);
const HERO_MEDIA_BTN =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function buildVideoCaptionVtt(title: string, duration: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} (${duration})\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

type EducationKind = "all" | "university" | "academy" | "public" | "online";

interface EducationEntry {
  id: string;
  name: string;
  kind: Exclude<EducationKind, "all">;
  region: string;
  summary: string;
  focus: string[];
  sourceUrl: string;
  sourceLabel: string;
  verifiedAt: string;
  currentProgram?: string;
}

const KIND_KO: Record<EducationKind, string> = {
  all: "전체",
  university: "대학 · 학과",
  academy: "학원 · 직업훈련",
  public: "공공 아카데미",
  online: "온라인 · 혼합",
};

const KIND_EN: Record<EducationKind, string> = {
  all: "All",
  university: "University · department",
  academy: "Academy · vocational",
  public: "Public academy",
  online: "Online · hybrid",
};

const KIND_SCENE: Record<EducationKind, SceneId> = {
  all: "townmap",
  university: "lesson",
  academy: "crew",
  public: "gathering",
  online: "cabin",
};

const EDUCATION_ENTRIES: EducationEntry[] = [
  {
    id: "ck-manhwa",
    name: "청강문화산업대학교 만화콘텐츠스쿨",
    kind: "university",
    region: "경기 이천",
    summary: "웹툰·만화, 웹소설·장르문학, 캐릭터 일러스트레이션을 스토리 IP 관점에서 교육하는 전공 과정이에요.",
    focus: ["웹툰", "웹소설", "일러스트", "웹툰PD", "포트폴리오"],
    sourceUrl: "https://www.ck.ac.kr/school-department/manwha/school",
    sourceLabel: "청강문화산업대학교 공식",
    verifiedAt: "2026-09-18",
  },
  {
    id: "komacon-academy",
    name: "한국만화웹툰아카데미",
    kind: "public",
    region: "경기 부천 · 프로그램별 상이",
    summary: "예비·신진 창작자를 대상으로 멘토링과 작품 제작을 연결하는 한국만화영상진흥원 교육 프로그램이에요.",
    focus: ["작가양성", "멘토링", "작품제작", "데뷔", "청소년캠프"],
    sourceUrl: "https://www.komacon.kr/b_sys/index.asp?b_code=4&s_cate=1&s_fld=&s_txt=",
    sourceLabel: "한국만화영상진흥원 공식",
    verifiedAt: "2026-09-18",
    currentProgram: "2026 한국만화웹툰아카데미 및 청소년웹툰캠프 공고 확인",
  },
  {
    id: "seoul-it-webtoon",
    name: "서울IT아카데미 홍대 · 웹툰/애니메이션",
    kind: "academy",
    region: "서울 마포",
    summary: "기획·콘티·배경·채색·선화와 포트폴리오를 묶은 웹툰 제작 취업과정을 운영해요.",
    focus: ["기획", "콘티", "배경", "채색", "선화", "취업"],
    sourceUrl: "https://www.seoulit.or.kr/edu/class_index_u.html",
    sourceLabel: "서울IT아카데미 공식",
    verifiedAt: "2026-09-18",
    currentProgram: "2026 생성형 AI 웹툰 제작 및 웹툰 전문인력 과정",
  },
  {
    id: "mbc-amca",
    name: "MBC C&I AI Multi-contents Creator Academy",
    kind: "online",
    region: "과정별 온·오프라인",
    summary: "웹툰·웹소설·OTT 등 생성형 AI 기반 콘텐츠 제작을 실제 포트폴리오까지 연결하는 통합 교육 과정이에요.",
    focus: ["AI", "웹툰", "웹소설", "영상", "포트폴리오"],
    sourceUrl: "https://www.mbcac.com/amca2026/",
    sourceLabel: "MBC C&I AMCA 공식",
    verifiedAt: "2026-09-18",
    currentProgram: "2026 Creator Recruitment",
  },
];

export function EducationHubPage() {
  const bt = useBilingual(SCOPE);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [kind, setKind] = useState<EducationKind>(() => parseEducationKindParam(searchParams.get("kind")));
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [copyEduState, setCopyEduState] = useState<"idle" | "copied" | "failed">("idle");
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const [telemetryOpen, setTelemetryOpen] = useState(isExpert);
  const copyTimerRef = useRef<number | null>(null);
  const isEn = bt("ko", "en") === "en";

  useEffect(() => {
    setTelemetryOpen(isExpert);
  }, [isExpert]);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const syncEducationParams = (nextKind: EducationKind, nextQuery: string) => {
    setKind(nextKind);
    setQuery(nextQuery);
    const next = new URLSearchParams(searchParams);
    if (nextKind !== "all") next.set("kind", nextKind);
    else next.delete("kind");
    if (nextQuery.trim()) next.set("q", nextQuery);
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyEduLink = async () => {
    const next = new URLSearchParams();
    if (kind !== "all") next.set("kind", kind);
    if (query.trim()) next.set("q", query.trim());
    const qs = next.toString();
    const ok = await copyText(`${window.location.origin}${location.pathname}${qs ? `?${qs}` : ""}`);
    setCopyEduState(ok ? "copied" : "failed");
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyEduState("idle"), 2400);
  };

  const needle = query.trim().toLocaleLowerCase();
  const items = EDUCATION_ENTRIES.filter((item) => {
    if (kind !== "all" && item.kind !== kind) return false;
    if (!needle) return true;
    return [
      item.name,
      item.region,
      item.summary,
      item.focus.join(" "),
      item.currentProgram ?? "",
    ].join(" ").toLocaleLowerCase().includes(needle);
  });

  const handleExportEduCsv = () => {
    if (items.length === 0) return;
    const csv = buildEducationDirectoryCsv(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-education-hub-${kind}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const kindLabel = (value: EducationKind) => bt(KIND_KO[value], KIND_EN[value]);

  const more: MoreItem[] = [
    { id: "recipes", label: bt("제작 레시피 보기", "View production recipes"), to: "/learn/recipes", icon: BookOpen },
    {
      id: "copy",
      label: copyEduState === "copied"
        ? bt("검색 주소 복사됨", "Filter link copied")
        : copyEduState === "failed"
          ? bt("주소창에서 복사해 주세요", "Copy URL from address bar")
          : bt("검색 주소 복사", "Copy filter link"),
      icon: copyEduState === "copied" ? Check : Link2,
      onSelect: () => { void handleCopyEduLink(); },
    },
    { id: "csv", label: bt("교육기관 비교 CSV", "Export directory CSV"), icon: FileSpreadsheet, disabled: items.length === 0, onSelect: handleExportEduCsv },
  ];

  return (
    <div data-testid="education-hub-root" data-ui-experience={experienceLevel}>
    <CreatorEcosystemLayout
      scene="artclass"
      title={bt("성장 · 교육", "Growth")}
      intro={bt(
        "대학·학원·공공 교육과 지원사업을 공식 출처 확인일 기준으로 한눈에 비교해요.",
        "Compare universities, academies, public programs, and grants with verified official dates.",
      )}
      action={{ label: bt("지원사업", "Grants"), to: "/opportunities?q=웹툰", icon: Compass }}
      more={more}
    >
      <section className="grid gap-3">
        <div className="flex items-center gap-2">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">{bt("교육기관 검색", "Search institutions")}</span>
            <Search
              size={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => syncEducationParams(kind, event.target.value)}
              placeholder={bt("웹툰, 콘티, 취업, AI, 지역 등으로 검색", "Search by webtoon, storyboard, jobs, AI, region…")}
              className="min-h-11 w-full rounded-lg border border-line bg-canvas pl-10 pr-3 text-sm text-fg"
            />
          </label>
          <MoreMenu
            label={`${bt("교육기관 유형", "Institution type")}: ${kindLabel(kind)}`}
            text={kind === "all" ? bt("기관 유형", "Type") : kindLabel(kind)}
            items={(Object.keys(KIND_KO) as EducationKind[]).map((value) => ({
              id: value, label: kindLabel(value), scene: KIND_SCENE[value], active: kind === value, onSelect: () => syncEducationParams(value, query),
            }))}
          />
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {items.map((item) => {
          return (
            <article key={item.id} className="overflow-hidden rounded-2xl border border-line bg-panel">
              <div className="relative h-28 overflow-hidden sm:h-32">
                <ScenePanel scene={KIND_SCENE[item.kind]} ratio="fill" playback="still" decorative />
              </div>
              <div className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
                    {kindLabel(item.kind)}
                  </span>
                  <span className="text-xs text-fg-3">{item.region}</span>
                </div>
                <h2 className="mt-3 text-xl font-bold [word-break:keep-all]">{item.name}</h2>
                <details className="group/edu-detail mt-3 border-t border-line/70 pt-1">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
                    <span>{bt("소개", "About")}</span>
                    <ChevronDown
                      size={15}
                      aria-hidden="true"
                      className="shrink-0 text-fg-3 transition-transform duration-150 group-open/edu-detail:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  <div className="pt-1">
                    <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">{item.summary}</p>
                    {item.currentProgram ? (
                      <p className="mt-3 rounded-lg bg-raised p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                        {bt("현재 확인", "Currently")}: {item.currentProgram}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.focus.map((tag) => (
                        <span key={tag} className="rounded-full border border-line px-2.5 py-1 text-xs text-fg-2">
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex min-h-11 items-center gap-1 font-bold text-accent"
                    >
                      {item.sourceLabel}<ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  </div>
                </details>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
                  <span className="text-xs tabular-nums text-fg-3">{bt("공식 정보 확인", "Official info verified")} {item.verifiedAt}</span>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {!items.length ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line bg-panel px-6 py-12 text-center">
          <ScenePanel scene="lost" playback="still" decorative className="w-full max-w-xs" />
          <div>
            <h2 className="text-lg font-bold [word-break:keep-all]">{bt("조건에 맞는 교육기관이 없어요", "No institutions match")}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {bt("다른 키워드나 유형을 선택해 보세요.", "Try a different keyword or type.")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => syncEducationParams("all", "")}
            className="inline-flex min-h-11 items-center rounded-xl border border-accent/60 bg-accent-soft px-5 text-sm font-bold text-accent transition-colors hover:bg-accent-soft/80 motion-reduce:transition-none [word-break:keep-all]"
          >
            {bt("검색 초기화", "Clear search")}
          </button>
        </div>
      ) : null}

      <details
        data-testid="education-hub-telemetry-disclosure"
        className="group/edu-telemetry rounded-2xl border border-line bg-panel/50 px-3.5 py-1"
        open={telemetryOpen}
        onToggle={(event) => setTelemetryOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
          <span>{bt("교육 과정 유형 분포 · 오디오 요약", "Institution type split & audio")}</span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/edu-telemetry:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="border-t border-line/70 py-3" {...{ [PAGE_EXTRAS_PANEL]: "" }}>
          <SurfaceTelemetryAudioHud
            testId="education-hub-telemetry-hud"
            audioButtonTestId="education-hub-audio-btn"
            active={telemetryOpen}
            locale={isEn ? "en" : "ko"}
            title={bt("교육 과정 유형 분포", "Institution type split")}
            summaryBadge={bt(`${items.length}개 기관`, `${items.length} listed`)}
            segments={[
              { id: "univ", label: bt("대학 과정", "University"), value: items.filter((i) => i.kind === "university").length, tone: "good" },
              { id: "pub", label: bt("공공·직업", "Public & academy"), value: items.filter((i) => i.kind === "public" || i.kind === "academy").length, tone: "accent" },
              { id: "online", label: bt("혼합·AI", "Hybrid & AI"), value: items.filter((i) => i.kind === "online").length, tone: "cool" },
            ]}
          />
        </div>
      </details>

      <AtelierPageVisualHero
        testId="education-hub-atelier-hero"
        imageSrc={EDUCATION_HERO.src}
        imageAlt={bt(EDUCATION_HERO.altKo, EDUCATION_HERO.altEn)}
        eyebrow={bt(EDUCATION_HERO.eyebrowKo, EDUCATION_HERO.eyebrowEn)}
        title={bt(EDUCATION_HERO.titleKo, EDUCATION_HERO.titleEn)}
        subtitle={bt(EDUCATION_HERO.subtitleKo, EDUCATION_HERO.subtitleEn)}
        chips={EDUCATION_HERO.chips.map((chip) => ({
          label: bt(chip.labelKo, chip.labelEn),
          value: bt(chip.valueKo, chip.valueEn),
        }))}
        disclosureLabel={bt("창작자 커리어 영상 · 오디오 브리핑", "Creator career video & audio briefings")}
        disclosureCount={2}
      >
        <div className="grid gap-3 md:grid-cols-2">
          {CAREER_VIDEO_GUIDE ? (
            <article className="flex flex-col gap-2.5 overflow-hidden rounded-xl border border-line bg-card p-3">
              <div className="overflow-hidden rounded-lg bg-panel outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10">
                {heroVideoOpen ? (
                  <video
                    data-testid="education-hub-career-video"
                    controls
                    preload="none"
                    playsInline
                    poster={CAREER_VIDEO_GUIDE.posterSrc}
                    src={CAREER_VIDEO_GUIDE.videoSrc}
                    aria-label={bt(CAREER_VIDEO_GUIDE.titleKo, CAREER_VIDEO_GUIDE.titleEn)}
                    className="aspect-video w-full object-cover"
                  >
                    <track
                      kind="captions"
                      src={buildVideoCaptionVtt(
                        bt(CAREER_VIDEO_GUIDE.titleKo, CAREER_VIDEO_GUIDE.titleEn),
                        CAREER_VIDEO_GUIDE.durationLabel,
                      )}
                      srcLang={isEn ? "en" : "ko"}
                      label={bt("자막", "Captions")}
                      default
                    />
                  </video>
                ) : (
                  <img
                    src={CAREER_VIDEO_GUIDE.posterSrc}
                    alt={bt(CAREER_VIDEO_GUIDE.titleKo, CAREER_VIDEO_GUIDE.titleEn)}
                    width={768}
                    height={432}
                    loading="lazy"
                    decoding="async"
                    className="aspect-video w-full object-cover"
                  />
                )}
              </div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt(CAREER_VIDEO_GUIDE.titleKo, CAREER_VIDEO_GUIDE.titleEn)}
                </span>
                <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-0.5 font-mono text-[11px] text-fg-2 tabular-nums">
                  {CAREER_VIDEO_GUIDE.durationLabel}
                </span>
              </div>
              <button
                type="button"
                data-testid="education-hub-video-toggle"
                aria-pressed={heroVideoOpen}
                onClick={() => setHeroVideoOpen((prev) => !prev)}
                className={`${HERO_MEDIA_BTN} w-fit ${heroVideoOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
              >
                {heroVideoOpen ? <X size={13} aria-hidden="true" /> : <Film size={13} aria-hidden="true" />}
                <span>{heroVideoOpen ? bt("영상 닫기", "Close video") : bt("커리어 영상 보기", "Watch career brief")}</span>
              </button>
            </article>
          ) : null}
          {ECOSYSTEM_AUDIO_GUIDE ? (
            <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
                  <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-medium text-accent">
                    {bt(ECOSYSTEM_AUDIO_GUIDE.badgeKo, ECOSYSTEM_AUDIO_GUIDE.badgeEn)}
                  </span>
                </div>
                <p className="m-0 text-xs font-semibold text-fg [word-break:keep-all]">
                  {bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                </p>
                <p className="m-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                  {bt(
                    "교육 유형별 특징과 공식 모집 공고 확인 순서를 짧은 음성 브리핑으로 먼저 훑어보세요.",
                    "Preview program types and official notice checks in a short audio briefing.",
                  )}
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  data-testid="education-hub-guide-audio-toggle"
                  aria-pressed={heroAudioOpen}
                  onClick={() => setHeroAudioOpen((prev) => !prev)}
                  className={`${HERO_MEDIA_BTN} ${heroAudioOpen ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"}`}
                >
                  {heroAudioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                  <span>{heroAudioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 브리핑 듣기", "Listen to briefing")}</span>
                </button>
                {heroAudioOpen ? (
                  <audio
                    data-testid="education-hub-guide-audio"
                    controls
                    preload="none"
                    src={ECOSYSTEM_AUDIO_GUIDE.src}
                    aria-label={bt(ECOSYSTEM_AUDIO_GUIDE.titleKo, ECOSYSTEM_AUDIO_GUIDE.titleEn)}
                    className="w-full"
                  >
                    <track
                      kind="captions"
                      src={ECOSYSTEM_AUDIO_GUIDE.captionsSrc}
                      srcLang="ko"
                      label={bt("한국어 자막", "Korean captions")}
                      default
                    />
                  </audio>
                ) : null}
              </div>
            </article>
          ) : null}
        </div>
      </AtelierPageVisualHero>

    </CreatorEcosystemLayout>
    </div>
  );
}
