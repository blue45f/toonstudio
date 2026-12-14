import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Check,
  CirclePlay,
  Cpu,
  Database,
  Download,
  FileOutput,
  Landmark,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Link2,
  Network,
  PanelsTopLeft,
  Play,
  Presentation,
  Save,
  Search,
  Sparkles,
  UsersRound,
} from "lucide-react";

import {
  buildAboutOverviewCsv,
  downloadAboutOverviewCsv,
  parseAboutQueryParam,
  parseAboutRoleParam,
  type AboutCsvRow,
} from "./about-page-csv";
import { DocumentToneSurface } from "./document-tone-surface";
import { AboutSectionNav } from "./AboutSectionNav";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { HeroBlock } from "@/shared/components/layout";
import { Container } from "@/shared/components/section";
import { AboutFeatureShowcase, type AboutFeature } from "@/domains/marketing/public/about-feature-showcase";
import {
  AboutJourneyPager,
  IntroActions,
  IntroSectionHeading,
  ServiceFlowNext,
} from "@/domains/marketing/public/intro-primitives";
import { SeriesWeekPreview } from "@/domains/creator/public/series-week-preview";
import { INTRO_PAGE, INTRO_SECTION } from "@/domains/marketing/public/intro-tokens";

import "./about-overview.css";

const SCOPE = "domains.legal.AboutPage";

/** 긴 소개에서도 원하는 내용으로 바로 이동할 수 있는 페이지 내 길잡이. */
const PAGE_JUMPS = [
  { target: "about-features-title", ko: "핵심 기능", en: "Core features" },
  { target: "about-how-title", ko: "제작 흐름", en: "Creative workflow" },
  { target: "about-audience-title", ko: "내 역할로 시작", en: "Start by role" },
  { target: "about-explore-title", ko: "영상·더 알아보기", en: "Films and resources" },
] as const;

/** 첫 화면의 한 줄 가치 세 가지(예전 '왜 ToonStudio' 섹션). 자세한 기준은 제품 원칙 페이지가 소유한다. */
const VALUE_CHIPS = [
  { icon: Layers, ko: "설치 없이 바로 브라우저에서", en: "No installation" },
  { icon: Save, ko: "원고 저장과 내보내기", en: "Save and export your work" },
  { icon: UsersRound, ko: "팀과 함께 검수", en: "Team review" },
] as const;

/** 발표·소개의 핵심 기능 다섯 가지. 모두 실제 작업공간으로 연결한다. */
const ABOUT_CORE_FEATURES = [
  {
    id: "drawing",
    image: "/brand/atelier-editorial/about-manuscript-start.webp",
    href: "/studio/canvas",
    secondary: "/studio/comic",
    ko: { tab: "드로잉", title: "드로잉·컷 연출", body: "브러시, 레이어, 보정부터 컷, 말풍선, 식자까지 하나의 캔버스에서 다룹니다.", points: ["브러시 226종과 레이어, 선택, 보정", "컷 분할과 말풍선, 식자까지 같은 화면에서", "자동 저장과 버전 기록으로 되돌리기"], cta: "캔버스 열기", secondaryCta: "컷툰 편집기" },
    en: { tab: "Drawing", title: "Drawing and panels", body: "Brushes, layers and corrections sit next to panels, balloons and lettering on one canvas.", points: ["226 brushes with layers, selection and adjustments", "Panels, balloons and lettering on the same screen", "Autosave and version history to roll back"], cta: "Open the canvas", secondaryCta: "Comic editor" },
  },
  {
    id: "three-d",
    href: "/studio/assets/characters/new",
    secondary: "/studio/bg3d",
    ko: { tab: "3D", title: "3D 캐릭터·배경", body: "프리셋 캐릭터의 포즈와 3D 배경·카메라 구도를 잡아 현재 컷에 연결합니다.", points: ["얼굴, 헤어, 의상, 포즈 프리셋", "카메라 앵글로 어려운 구도 잡기", "3D 배경을 컷의 밑그림으로"], cta: "3D 캐릭터 만들기", secondaryCta: "3D 배경 스튜디오" },
    en: { tab: "3D", title: "3D characters and sets", body: "Pose preset characters, frame 3D sets and cameras, then bring them to the panel.", points: ["Face, hair, outfit and pose presets", "Camera angles for difficult compositions", "3D sets as a base for the panel"], cta: "Create a 3D character", secondaryCta: "3D background studio" },
  },
  {
    id: "collaboration",
    href: "/production",
    secondary: "/production/projects/sample-project/overview",
    ko: { tab: "협업", title: "연재 관리", body: "이번 화는 누가 어디까지 그렸을까요? 회차별로 마감과 담당자를 보고, 수정할 곳은 원고에 바로 표시해요.", points: ["작업별 담당자와 마감", "컷에 남긴 수정 요청", "검수와 승인 기록"], cta: "연재 관리 열기", secondaryCta: "샘플 프로젝트 체험" },
    en: { tab: "Team", title: "Manage your series", body: "See who’s working on an episode and when it’s due. Mark changes right on the page.", points: ["Track progress as cards on a production board", "Owners, deadlines and review state at a glance", "Revision requests and approvals on record"], cta: "Open production", secondaryCta: "Try a sample project" },
  },
  {
    id: "virtual-studio",
    image: "/brand/atelier-editorial/about-manuscript-together.webp",
    href: "/studio/space",
    secondary: "/collaborate",
    ko: { tab: "가상 스튜디오", title: "가상 스튜디오", body: "내 캐릭터로 걷고 만나며, 같은 공간에서 팀과 이야기하고 함께 작업합니다.", points: ["내 캐릭터로 공간을 걸어 다니기", "가까이 다가가면 대화", "팀이 모이는 작업실·회의 공간"], cta: "가상 스튜디오 입장", secondaryCta: "함께할 사람 찾기" },
    en: { tab: "Virtual studio", title: "Virtual studio", body: "Walk and meet as your character, then talk and work with the team in the same space.", points: ["Walk the space as your character", "Talk when you come close", "Shared rooms for work and meetings"], cta: "Enter the virtual studio", secondaryCta: "Find collaborators" },
  },
  {
    id: "ai",
    image: "/brand/atelier-editorial/about-manuscript-story.webp",
    href: "/studio/ai-lab",
    secondary: "/about/principles",
    ko: { tab: "AI 보조", title: "AI 보조", body: "반복 작업과 아이디어 탐색을 돕고, 결과 적용과 최종 판단은 창작자가 결정합니다.", points: ["장면 구도·대사 아이디어 제안", "내 API 키로, 내가 고른 도구", "적용 여부는 항상 창작자가 선택"], cta: "AI 도구 보기", secondaryCta: "AI 원칙 보기" },
    en: { tab: "AI assist", title: "AI assistance", body: "AI helps with repetition and exploration while the creator decides what is applied and final.", points: ["Ideas for framing and dialogue", "Your API key, your chosen tools", "The creator always chooses what to apply"], cta: "See AI tools", secondaryCta: "Read the AI principle" },
  },
] as const satisfies readonly AboutFeature[];

/** 한 작품이 지나는 네 단계와 각 단계에서 남는 결과물. 자세한 일곱 단계는 /about/workflow가 소유한다. */
const HOW_IT_WORKS = [
  { id: "plan", icon: BookOpen, href: "/story-lab", ko: { title: "기획", output: "인물표·시놉시스" }, en: { title: "Plan", output: "Cast sheet · synopsis" } },
  { id: "create", icon: PanelsTopLeft, href: "/create", ko: { title: "제작", output: "컷, 말풍선, 3D 구도" }, en: { title: "Create", output: "Panels · balloons · 3D framing" } },
  { id: "review", icon: UsersRound, href: "/production", ko: { title: "연재 관리", output: "회차별 마감과 수정 요청" }, en: { title: "Manage series", output: "Deadlines and revisions" } },
  { id: "publish", icon: FileOutput, href: "/studio/publish", ko: { title: "검수·내보내기", output: "연재처 규격에 맞춘 원고" }, en: { title: "Review and export", output: "Platform-ready pages" } },
] as const;

/** 역할별 시작점. 처음 온 사람이 자기 역할에서 바로 출발한다. */
const AUDIENCES = [
  { href: "/story-lab", icon: Sparkles, ko: { title: "스토리 작가", cta: "스토리 기획하기" }, en: { title: "Story writers", cta: "Plan the story" } },
  { href: "/create", icon: Layers, ko: { title: "1인 작가", cta: "새 작품 시작하기" }, en: { title: "Solo creators", cta: "Start a new work" } },
  { href: "/production", icon: UsersRound, ko: { title: "제작팀", cta: "연재 관리 둘러보기" }, en: { title: "Production teams", cta: "Explore production" } },
  { href: "/learn", icon: BookOpen, ko: { title: "처음 배우는 입문자", cta: "제작 배우기" }, en: { title: "Beginners", cta: "Learn creation" } },
] as const;

const AUDIENCE_HREFS = AUDIENCES.map((item) => item.href);

/** 영상으로 먼저 보고 싶은 사람을 위한 두 편. 포스터는 저장소에 이미 있는 자산이다. */
const EXPLORE_FILMS = [
  { href: "/product-tour", poster: "/brand/toonstudio-product-tour-poster.jpg", time: "9:18", ko: { title: "9분 18초 제품 투어", meta: "챕터 10개, 한국어와 영어 자막" }, en: { title: "9-minute 18-second product tour", meta: "10 chapters · KO/EN captions" } },
  { href: "/brand-film", poster: "/brand/toonstudio-film-poster.jpg", time: "0:24", ko: { title: "24초 브랜드 필름", meta: "창작 흐름을 짧게" }, en: { title: "24-second brand film", meta: "The creative flow, in brief" } },
] as const;

/**
 * 읽을거리: 전체 기능 지도, 만든 기술(아키텍처 해설·제작 스토리·발표 모드·도감), 작품을 지키는 습관, 출처 안내.
 * 기술 자료로 이어지는 본문 링크는 여기뿐이라(소개 메뉴의 '기술과 신뢰' 탭 제외) 섹션을 늘리지 않고 이 줄에 둔다.
 */
const MORE_LINKS = [
  { href: "/features", icon: LayoutGrid, ko: "전체 기능 보기", en: "All features at a glance" },
  { href: "/promo-library", icon: CirclePlay, ko: "홍보 영상 자료실 (204편)", en: "Promo video library (204 clips)" },
  { href: "/showcase/promo", icon: Play, ko: "작품 홍보 영상 만들기", en: "Make a promo for my work" },
  { href: "/about/technology/videos", icon: Presentation, ko: "기술 영상 제작 구조", en: "Engineering video system" },
  { href: "/about/technology/architecture", icon: Network, ko: "기술 아키텍처 해설", en: "Architecture guide" },
  { href: "/about/technology/story", icon: Cpu, ko: "기술 제작 스토리", en: "Engineering story" },
  { href: "/about/technology/deck", icon: Presentation, ko: "기술 발표 모드", en: "Engineering presentation mode" },
  { href: "/about/technology/atlas", icon: Boxes, ko: "기술 도감", en: "Technology atlas" },
  { href: "/help", icon: LifeBuoy, ko: "저장·복구 도움말", en: "Saving and recovery help" },
  { href: "/about/data", icon: Database, ko: "데이터 출처", en: "Data sources" },
  { href: "/ir", icon: Landmark, ko: "IR · 투자 소개", en: "IR · Investor brief" },
] as const;

export function AboutPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [resourceQuery, setResourceQuery] = useState(() => parseAboutQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);
  const role = searchParams.get("role");
  const activeRoleHref = parseAboutRoleParam(role?.trim() === "/studio/new" ? "/create" : role, AUDIENCE_HREFS);

  useDocumentTitle(bi("서비스 소개 · 첫 컷부터 연재까지", "About · From sketch to series"));

  const updateResourceQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setResourceQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) {
      next.set("q", cleaned.trim());
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  const trimmedQuery = resourceQuery.trim().toLowerCase();
  const visibleMoreLinks = trimmedQuery
    ? MORE_LINKS.filter((link) => `${link.ko} ${link.en} ${link.href}`.toLowerCase().includes(trimmedQuery))
    : MORE_LINKS;

  const handleCopyAboutLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (resourceQuery.trim()) params.set("q", resourceQuery.trim());
    if (activeRoleHref) params.set("role", activeRoleHref);
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportCsv = () => {
    const rows: AboutCsvRow[] = [
      ...ABOUT_CORE_FEATURES.map((item) => ({
        category: locale === "en" ? "Core Feature" : "핵심 기능",
        title: locale === "en" ? item.en.title : item.ko.title,
        detail: locale === "en" ? item.en.body : item.ko.body,
        href: item.href,
      })),
      ...HOW_IT_WORKS.map((step) => ({
        category: locale === "en" ? "Workflow Stage" : "제작 단계",
        title: locale === "en" ? step.en.title : step.ko.title,
        detail: locale === "en" ? step.en.output : step.ko.output,
        href: step.href,
      })),
      ...AUDIENCES.map((aud) => ({
        category: locale === "en" ? "Role Entry" : "역할별 시작점",
        title: locale === "en" ? aud.en.title : aud.ko.title,
        detail: locale === "en" ? aud.en.cta : aud.ko.cta,
        href: aud.href,
      })),
      ...visibleMoreLinks.map((link) => ({
        category: locale === "en" ? "Resource" : "참고 자료",
        title: locale === "en" ? link.en : link.ko,
        detail: link.href,
        href: link.href,
      })),
    ];
    downloadAboutOverviewCsv(`toonstudio-about-overview-${locale}.csv`, buildAboutOverviewCsv(rows, locale));
  };

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className={`about-overview ${INTRO_PAGE}`}>
        <HeroBlock
          title={bi("한 화를 그리고, 다음 화를 준비하는 곳.", "Draw this episode. Plan the next.")}
          lede={bi("툰스튜디오에서 콘티를 짜고 웹툰을 그려 보세요. 원고에 바로 의견을 남기고 회차별 마감도 챙길 수 있어요.", "Plan your story and draw your webtoon in ToonStudio. Leave notes on the page and keep track of every episode deadline.")}
          actions={(
            <IntroActions
              primary={{ href: "/create", label: bi("새 작품 시작하기", "Start a new work") }}
              secondary={{ href: "/product-tour", label: bi("9분 18초 제품 투어 보기", "Watch the 9-minute 18-second tour"), icon: CirclePlay }}
            />
          )}
          media={(
            <div className="grid gap-3">
              <SeriesWeekPreview />
              <ul className="about-overview__values" aria-label={bi("ToonStudio의 약속", "What ToonStudio stands for")}>
                {VALUE_CHIPS.map((chip) => {
                  const Icon = chip.icon;
                  return (
                    <li key={chip.en} className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold leading-5 text-fg-2">
                      <Icon size={16} className="shrink-0 text-fg-3" aria-hidden="true" /><span>{bi(chip.ko, chip.en)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        />

        <AboutSectionNav variant="compact" className="mt-4" />

        <nav className="about-overview__jump-nav" aria-label={bi("이 페이지 바로가기", "On this page")}>
          <p className="text-sm font-bold text-fg">{bi("궁금한 내용으로 바로 가기", "Explore what matters to you")}</p>
          <ol className="about-overview__jumps">
            {PAGE_JUMPS.map((item) => (
              <li key={item.target}>
                <a href={`#${item.target}`}>
                  <span>{bi(item.ko, item.en)}</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <section className="pb-8 pt-8 sm:pb-12 sm:pt-12" aria-labelledby="about-features-title">
          <IntroSectionHeading
            id="about-features-title"
            title={bi("원고를 만드는 도구", "Tools for your webtoon")}
          />
          <div className="mt-5">
            <AboutFeatureShowcase features={ABOUT_CORE_FEATURES} label={bi("핵심 기능", "Core features")} />
          </div>
        </section>

        <section className={INTRO_SECTION} aria-labelledby="about-how-title">
          <IntroSectionHeading
            id="about-how-title"
            title={bi("한 편이 완성되기까지", "How an episode takes shape")}
            action={(
              <Link href="/about/workflow" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-fg-2 hover:text-fg hover:underline">
                {bi("일곱 단계 자세히 보기", "See all seven stages")}<ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          />
          <ol className="about-overview__steps mt-5" aria-label={bi("작품이 지나는 네 단계", "Four stages of a work")}>
            {HOW_IT_WORKS.map((step) => {
              const Icon = step.icon;
              const copy = bi(step.ko, step.en);
              return (
                <li key={step.id}>
                  <Link href={step.href} className="about-overview__step">
                    <Icon size={21} className="text-fg-2" aria-hidden="true" />
                    <span className="mt-4 flex items-center justify-between gap-2 font-bold text-fg">{copy.title}<ArrowRight size={15} className="shrink-0 text-fg-3" aria-hidden="true" /></span>
                    <span className="mt-1 text-sm leading-6 text-fg-2">{copy.output}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>

        <section className={INTRO_SECTION} aria-labelledby="about-audience-title">
          <IntroSectionHeading
            id="about-audience-title"
            title={bi("어떤 일을 맡고 있나요?", "What’s your role?")}
          />
          <ul className="mt-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4" aria-label={bi("역할별 시작점", "Starting points by role")}>
            {AUDIENCES.map((audience) => {
              const Icon = audience.icon;
              const copy = bi(audience.ko, audience.en);
              const isHighlighted = activeRoleHref === audience.href;
              return (
                <li key={audience.href} className="min-w-0">
                  <Link href={audience.href} className={`about-overview__audience group flex h-full min-h-16 flex-col items-start gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:p-4 ${isHighlighted ? "border-accent ring-2 ring-accent/40" : "border-line"}`}>
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-line text-fg-2"><Icon size={19} aria-hidden="true" /></span>
                    <span className="min-w-0">
                      <span className="block break-keep text-sm font-bold text-fg sm:text-base">{copy.title}</span>
                      <span className="mt-0.5 flex items-center gap-1 break-keep text-sm font-semibold text-fg-2">{copy.cta}<ArrowRight size={13} className="shrink-0" aria-hidden="true" /></span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section className={INTRO_SECTION} aria-labelledby="about-explore-title">
          <IntroSectionHeading
            id="about-explore-title"
            title={bi("영상으로 보는 작업실", "Watch the studio in action")}
          />
          <ul className="about-overview__films mt-5" aria-label={bi("소개 영상", "Introduction films")}>
            {EXPLORE_FILMS.map((film) => {
              const copy = bi(film.ko, film.en);
              return (
                <li key={film.href} className="min-w-0">
                  <Link href={film.href} className="about-overview__film group grid overflow-hidden rounded-xl border border-line bg-card transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
                    <span className="about-overview__poster relative block overflow-hidden bg-panel">
                      <img src={film.poster} alt="" width={1280} height={720} loading="lazy" decoding="async" className="size-full object-cover" />
                      <span className="absolute inset-0 grid place-items-center">
                        <span className="grid size-10 place-items-center rounded-full bg-canvas/85 text-fg"><Play size={20} fill="currentColor" aria-hidden="true" /></span>
                      </span>
                      <span className="absolute bottom-2 right-2 rounded-md bg-canvas/80 px-1.5 py-0.5 text-xs font-bold tabular-nums text-fg">{film.time}</span>
                    </span>
                    <span className="flex items-center justify-between gap-3 p-3.5">
                      <span className="min-w-0">
                        <span className="block break-keep font-bold text-fg">{copy.title}</span>
                        <span className="mt-0.5 block break-keep text-sm text-fg-2">{copy.meta}</span>
                      </span>
                      <ArrowRight size={17} className="shrink-0 text-fg-3" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
            <label className="relative flex min-w-[min(100%,13.75rem)] flex-1 items-center">
              <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                data-testid="about-resource-search"
                value={resourceQuery}
                onChange={(event) => updateResourceQuery(event.target.value)}
                placeholder={bi("기능·기술 자료 검색", "Filter features & resources")}
                aria-label={bi("더 알아보기 자료 검색", "Filter explore resources")}
                className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="about-copy-link"
                onClick={() => void handleCopyAboutLink()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
              >
                {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                {copiedLink ? bi("소개 주소 복사됨", "Link copied") : bi("소개 주소 복사", "Copy about link")}
              </button>
              <button
                type="button"
                data-testid="about-export-csv"
                onClick={handleExportCsv}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
              >
                <Download size={14} aria-hidden="true" />
                {bi("서비스 구성 CSV", "Export overview CSV")}
              </button>
            </div>
          </div>
          <details className="about-overview__resources mt-5" open={trimmedQuery ? true : undefined}>
            <summary>{bi("더 알아보기 · 기능과 기술 자료", "Explore more · features and technical resources")}</summary>
            {visibleMoreLinks.length === 0 ? <p className="my-3 text-sm text-fg-2" role="status">
              {bi("찾는 자료가 없어요. 검색어를 줄여 보세요.", "No matching resources. Try a shorter search.")}
            </p> : null}
            <ul className="about-overview__resource-links" aria-label={bi("더 알아보기", "Learn more")}>
              {visibleMoreLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <li key={link.href}>
                    <Link href={link.href} className="flex min-h-12 items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold leading-6 text-fg-2 hover:bg-raised hover:text-fg">
                      <Icon size={15} className="shrink-0 text-fg-3" aria-hidden="true" /><span>{bi(link.ko, link.en)}</span><ArrowRight size={13} className="ml-auto shrink-0" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </details>
        </section>

        <section className={INTRO_SECTION} aria-labelledby="about-start-title">
          <h2 id="about-start-title" className="sr-only">{bi("다음 단계", "Next steps")}</h2>
          <ServiceFlowNext current="about" />
          <AboutJourneyPager current="/about" variant="quiet" className="mt-3" />
        </section>
      </Container>
    </DocumentToneSurface>
  );
}
