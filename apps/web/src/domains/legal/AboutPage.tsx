import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowRight,
  Boxes,
  CirclePlay,
  Cpu,
  Database,
  Download,
  Landmark,
  Layers,
  LayoutGrid,
  LifeBuoy,
  Link2,
  Network,
  Pencil,
  Play,
  Presentation,
  Save,
  Search,
  UsersRound,
} from "lucide-react";

import {
  buildAboutOverviewCsv,
  downloadAboutOverviewCsv,
  parseAboutQueryParam,
  parseAboutRoleParam,
  type AboutCsvRow,
} from "./about-page-csv";
import { useFoldOpen } from "./use-fold-open";
import {
  AboutAtelierStoryTrio,
  AboutAudienceRoleGrid,
  AboutCreationWorldBanner,
  AboutWorkflowPipelineList,
  type AboutAudienceItem,
  type AboutWorkflowStepItem,
} from "./AboutPipelineVisualStage";
import { DocumentToneSurface } from "./document-tone-surface";
import { ABOUT_ITEMS } from "./about-section-items";
import { copyPageAddress } from "./copy-page-address";

import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { AboutFeatureShowcase, type AboutFeature } from "@/domains/marketing/public/about-feature-showcase";
import { AboutJourneyPager, ServiceFlowNext } from "@/domains/marketing/public/intro-primitives";
import { SeriesWeekPreview } from "@/domains/creator/public/series-week-preview";

import "./about-overview.css";
import "./legal-scene.css";

const SCOPE = "domains.legal.AboutPage";

/** 긴 소개에서도 원하는 내용으로 바로 이동할 수 있는 페이지 내 길잡이. */
const PAGE_JUMPS = [
  { target: "about-features-title", icon: Pencil, ko: "핵심 기능", en: "Core features" },
  { target: "about-how-title", icon: Network, ko: "제작 흐름", en: "Creative workflow" },
  { target: "about-audience-title", icon: UsersRound, ko: "내 역할로 시작", en: "Start by role" },
  { target: "about-explore-title", icon: Play, ko: "영상·더 알아보기", en: "Films and resources" },
] as const;

/** 첫 화면의 한 줄 가치 세 가지(예전 '왜 ToonStudio' 섹션). 자세한 기준은 제품 원칙 페이지가 소유한다. */
const VALUE_CHIPS = [
  { icon: Layers, ko: "설치 없이 브라우저에서", en: "No installation" },
  { icon: Save, ko: "2D·3D 작화와 소재·출고", en: "2D, 3D, assets and export" },
  { icon: UsersRound, ko: "팀 검수와 독자 발견까지", en: "Team review to discovery" },
] as const;

/** 발표·소개의 핵심 기능 다섯 가지. 모두 실제 작업공간으로 연결한다. */
const ABOUT_CORE_FEATURES = [
  {
    id: "drawing",
    image: "/brand/ink-tide/scenes/cabin.webp",
    href: "/studio/canvas",
    secondary: "/studio/comic",
    ko: { tab: "드로잉", title: "드로잉·컷 연출", body: "작화·컷 분할·말풍선을 한 캔버스에서 다뤄요.", points: ["브러시·레이어·선택·보정", "컷 분할·말풍선·식자 통합", "자동 저장과 버전 되돌리기"], cta: "캔버스 열기", secondaryCta: "컷툰 편집기" },
    en: { tab: "Drawing", title: "Drawing and panels", body: "Draw, split panels, and letter on one canvas.", points: ["Brushes, layers, and color tools", "Panels, balloons, and lettering", "Autosave and version history"], cta: "Open the canvas", secondaryCta: "Comic editor" },
  },
  {
    id: "three-d",
    // 비로그인 샘플 캐릭터를 실제 편집기에서 연 화면.
    capture: { src: "/brand/feature-captures/character-workbench.webp", height: 900,
      ko: "3D 캐릭터 작업실: 왼쪽 캐릭터 목록, 가운데 모델, 오른쪽 얼굴·헤어·의상·포즈 조절",
      en: "3D character workspace: character list, model viewport, and face, hair, outfit, and pose controls" },
    href: "/studio/assets/characters/new",
    secondary: "/studio/bg3d",
    ko: { tab: "3D", title: "3D 캐릭터·배경", body: "캐릭터 포즈와 3D 배경 구도를 컷에 바로 얹어요.", points: ["얼굴·헤어·의상·포즈 프리셋", "카메라 앵글로 구도 고정", "3D 배경을 밑그림으로 연결"], cta: "3D 캐릭터 열기", secondaryCta: "3D 배경" },
    en: { tab: "3D", title: "3D characters and sets", body: "Pose characters and frame 3D sets straight into panels.", points: ["Face, hair, outfit, pose presets", "Camera angle framing", "3D sets as panel guides"], cta: "Create a 3D character", secondaryCta: "3D background studio" },
  },
  {
    id: "collaboration",
    image: "/brand/ink-tide/scenes/crew.webp",
    href: "/production",
    secondary: "/production/projects/sample-project/overview",
    ko: { tab: "협업", title: "연재 관리", body: "회차 마감·담당자를 보고 원고에 수정을 바로 표시해요.", points: ["회차별 담당자·마감 현황", "컷 위 직접 수정 핀", "검수·승인 이력 기록"], cta: "연재 관리 열기", secondaryCta: "샘플 프로젝트 체험" },
    en: { tab: "Team", title: "Manage your series", body: "Track episode deadlines and pin revisions right on panels.", points: ["Episode owners and deadlines", "Pinned panel revision notes", "Recorded reviews and approvals"], cta: "Open series management", secondaryCta: "Try a sample project" },
  },
  {
    id: "virtual-studio",
    // 비로그인 기본 2D 로비. 특정 사용자의 작업실이나 계정은 표시하지 않는다.
    capture: { src: "/brand/feature-captures/virtual-studio-lobby.webp", height: 900,
      ko: "2D 가상 스튜디오 로비: 작업실과 라운지, 아바타, 말하기·몸짓·초대 도구",
      en: "2D virtual studio lobby with workrooms, a lounge, avatars, and talk, gesture, and invite controls" },
    href: "/studio/space",
    secondary: "/collaborate",
    ko: { tab: "가상 스튜디오", title: "가상 스튜디오", body: "아바타로 작업실을 걷고 팀과 바로 모여 대화해요.", points: ["아바타로 작업실 이동", "근접 음성·채팅 대화", "팀 공용 작업·회의실"], cta: "가상 스튜디오 입장", secondaryCta: "함께할 사람 찾기" },
    en: { tab: "Virtual studio", title: "Virtual studio", body: "Meet as avatars in shared rooms and work together.", points: ["Walk rooms as your avatar", "Proximity voice and chat", "Shared studio and meeting rooms"], cta: "Enter the virtual studio", secondaryCta: "Find collaborators" },
  },
  {
    id: "ai",
    image: "/brand/ink-tide/scenes/story.webp",
    href: "/studio/ai-lab",
    secondary: "/about/principles",
    ko: { tab: "AI 보조", title: "AI 보조", body: "반복·아이디어를 돕고 최종 적용은 창작자가 선택해요.", points: ["장면 구도·대사 초안 제안", "내 API 키·도구 직접 선택", "모든 결과 수동 승인 적용"], cta: "AI 도구 보기", secondaryCta: "AI 원칙 보기" },
    en: { tab: "AI assist", title: "AI assistance", body: "AI assists ideas; creators always decide what applies.", points: ["Framing and dialogue drafts", "Bring your own API key", "Manual creator approval only"], cta: "See AI tools", secondaryCta: "Read the AI principle" },
  },
] as const satisfies readonly AboutFeature[];

/** 툰스튜디오를 이루는 5대 기둥과 5대 도메인 안료. */
const ABOUT_PILLARS = [
  { href: "/studio", domain: "draw" as const, thumb: "/brand/ink-tide/scenes/draw-small.webp", ko: { title: "창작·작화", body: "브러시·컷·말풍선 바로 작화" }, en: { title: "Create & Draw", body: "Panels, ink, and balloons" } },
  { href: "/studio/bg3d", domain: "3d" as const, thumb: "/brand/ink-tide/scenes/minitown-small.webp", ko: { title: "3D 배경·캐릭터", body: "3D 공간·포즈 구도 배치" }, en: { title: "3D Backgrounds & Cast", body: "3D rooms and character poses" } },
  { href: "/market", domain: "market" as const, thumb: "/brand/ink-tide/scenes/stall-small.webp", ko: { title: "소재 마켓", body: "상업 검증 브러시·3D 소재" }, en: { title: "Asset Market", body: "Verified brushes and 3D assets" } },
  { href: "/production", domain: "collab" as const, thumb: "/brand/ink-tide/scenes/relay-small.webp", ko: { title: "연재 협업", body: "마감·핀 검수·팀 소통" }, en: { title: "Series & Team", body: "Schedules and pinned reviews" } },
  { href: "/discover", domain: "character" as const, thumb: "/brand/ink-tide/scenes/shelf-small.webp", ko: { title: "독자 발견", body: "작품 탐색·랭킹·서재 연결" }, en: { title: "Reader Discovery", body: "Charts, genres, and shelves" } },
] as const;

/** 한 작품이 지나는 다섯 단계(단일 정본 제작 공정). */
const HOW_IT_WORKS = [
  { id: "plan", scene: "story", href: "/story-lab", ko: { short: "기획", title: "기획·콘티", output: "인물·시놉시스·콘티" }, en: { short: "Plan", title: "Plan & Storyboard", output: "Cast · synopsis · beats" } },
  { id: "stage3d", scene: "pose", href: "/studio/bg3d", ko: { short: "3D", title: "3D·소재·리서치", output: "3D 배경·포즈·소재" }, en: { short: "3D", title: "3D, Assets & Research", output: "3D sets · poses · assets" } },
  { id: "create", scene: "brush", href: "/create", ko: { short: "작화", title: "작화·채색·식자", output: "컷·선화·채색·말풍선" }, en: { short: "Draw", title: "Draw, Color & Letter", output: "Panels · ink · balloons" } },
  { id: "review", scene: "note", href: "/production", ko: { short: "검수", title: "검수·연재 협업", output: "회차 마감·핀 수정" }, en: { short: "Review", title: "Review & Collaborate", output: "Deadlines · pin revisions" } },
  { id: "publish", scene: "press", href: "/studio/publish", ko: { short: "출고", title: "출고·독자 발견", output: "플랫폼 출고·독자 발견" }, en: { short: "Publish", title: "Export & Discovery", output: "Platform export · readers" } },
] as const satisfies readonly AboutWorkflowStepItem[];

/** 역할별 시작점. 직무 그림이 있으면 그 사람을, 직무가 아닌 입문자와 독자는 하는 일을 그린 장면을 보인다. */
const AUDIENCES = [
  { href: "/story-lab", job: "글·각색", ko: { short: "스토리 작가", title: "스토리 작가", cta: "스토리 기획하기" }, en: { short: "Writer", title: "Story writers", cta: "Plan the story" } },
  { href: "/create", job: "선화", ko: { short: "1인 작가", title: "1인 작가", cta: "새 작품 시작하기" }, en: { short: "Solo", title: "Solo creators", cta: "Start a new work" } },
  { href: "/production", job: "제작 관리", ko: { short: "제작팀", title: "제작팀", cta: "연재 관리 둘러보기" }, en: { short: "Team", title: "Production teams", cta: "Explore production" } },
  { href: "/learn", scene: "lesson", ko: { short: "입문자", title: "처음 배우는 입문자", cta: "제작 배우기" }, en: { short: "Beginner", title: "Beginners", cta: "Learn creation" } },
  { href: "/discover", scene: "pile", ko: { short: "독자", title: "작품 찾는 독자", cta: "작품 발견하기" }, en: { short: "Reader", title: "Readers", cta: "Discover stories" } },
] as const satisfies readonly AboutAudienceItem[];

const AUDIENCE_HREFS = AUDIENCES.map((item) => item.href);

/** 영상으로 먼저 보고 싶은 사람을 위한 두 편. */
const EXPLORE_FILMS = [
  { href: "/product-tour", scene: "train", time: "9:18", short: { ko: "제품 투어", en: "Product tour" }, ko: { title: "9분 18초 제품 투어", meta: "10챕터 · 한/영 자막" }, en: { title: "9-minute 18-second product tour", meta: "10 chapters · KO/EN captions" } },
  { href: "/brand-film", scene: "film", time: "0:24", short: { ko: "브랜드 필름", en: "Brand film" }, ko: { title: "24초 브랜드 필름", meta: "핵심 흐름 24초 요약" }, en: { title: "24-second brand film", meta: "24-second flow summary" } },
] as const;

/**
 * 읽을거리: 전체 기능 지도, 만든 기술(아키텍처 해설·제작 스토리·발표 모드·도감), 작품을 지키는 습관, 출처 안내.
 * 기술 자료로 이어지는 본문 링크는 여기뿐이라(소개 메뉴의 '기술과 신뢰' 탭 제외) 섹션을 늘리지 않고 이 줄에 둔다.
 */
const MORE_LINKS = [
  { href: "/features", icon: LayoutGrid, ko: "전체 기능 보기", en: "All features at a glance" },
  { href: "/promo-library", icon: CirclePlay, ko: "홍보 영상 자료실", en: "Promo video library" },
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

/** 비교 체험과 제작팀 파일럿. '더 알아보기' 접기 안에서 그림과 함께 보인다. */
const PROOF_CARDS = [
  {
    href: "/compare/studio#ai-collab-compare", image: "/brand/atelier-editorial/flow-team-02-review.webp",
    ko: { title: "단발 AI 도구와 뭐가 다른가요?", body: "컷 위 핀 검수, 버전 고정 승인, 다음 공정 인수가 한 원고에서 이어져요.", cta: "30초 협업·승인 비교 체험" },
    en: { title: "How is this different from AI generators?", body: "Pinned panel reviews, locked approvals, and handoffs stay bound to one episode.", cta: "Try 30s collaboration compare" },
  },
  {
    href: "/production#team-pilot-demand", image: "/brand/atelier-editorial/studio-live-collab-desk.webp",
    ko: { title: "제작팀 2주 파일럿을 찾고 있나요?", body: "로그인 없이 30초 만에 팀 인원과 병목을 남기고 익명 집계를 바로 봐요.", cta: "제작팀 수요·파일럿 남기기" },
    en: { title: "Exploring a 2-week team pilot?", body: "Share team size and bottlenecks in 30 seconds without signing in.", cta: "Share team pilot demand" },
  },
] as const;

export function AboutPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [resourceQuery, setResourceQuery] = useState(() => parseAboutQueryParam(searchParams.get("q")));
  const [failedProofSrcs, setFailedProofSrcs] = useState<ReadonlySet<string>>(() => new Set());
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
    await copyPageAddress(shareUrl);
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

  const resourceFold = useFoldOpen(Boolean(trimmedQuery));
  const more: MoreItem[] = [
    { label: bi("제품 투어", "Product tour"), to: "/product-tour", icon: CirclePlay },
    // 갈 곳을 여는 단추를 하나로 모은다. 나머지 소개 화면에는 이름표가 그대로 있다.
    ...ABOUT_ITEMS.filter((item) => item.href !== "/about").map((item) => ({ label: bi(item.ko, item.en).label, to: item.href, icon: item.icon })),
    ...PAGE_JUMPS.map((item) => ({ label: bi(item.ko, item.en), href: `#${item.target}`, icon: item.icon })),
    { label: bi("소개 주소 복사", "Copy about link"), icon: Link2, onSelect: () => void handleCopyAboutLink() },
    { label: bi("서비스 구성 CSV", "Export overview CSV"), icon: Download, onSelect: handleExportCsv },
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <div className="about-overview legal-scene">
        <SceneHead
          scene="attic"
          size="hero"
          title={bi("툰스튜디오", "ToonStudio")}
          titleId="about-title"
          action={{ label: bi("그려 보기", "Draw"), to: "/create", icon: Pencil }}
          more={more}
          moreLabel={bi("더보기", "More")}
        />

        <PageExtra>
          <p className="m-0 font-bold text-fg">{bi("한 화를 그리고, 다음 화를 준비하는 곳.", "Draw this episode. Plan the next.")}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{bi("기획·3D·작화·검수·출고를 한 작업실에서 이어 가요.", "Plan, build 3D, draw, review, and ship in one studio.")}</p>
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
        </PageExtra>
        <PageExtra headOnly><AboutCreationWorldBanner locale={locale} /></PageExtra>

        <section aria-labelledby="about-features-title" className="about-overview__tools">
          <AboutAtelierStoryTrio locale={locale} />
          <PictureGrid label={bi("툰스튜디오 5대 기둥", "ToonStudio five pillars")} min="9rem" className="about-overview__strip">
            {ABOUT_PILLARS.map((pillar) => {
              const copy = bi(pillar.ko, pillar.en);
              return (
                <PictureTile key={pillar.href} to={pillar.href} label={copy.title} description={copy.body}
                  art={<img src={pillar.thumb} alt="" width={640} height={426} loading="lazy" decoding="async" />} />
              );
            })}
          </PictureGrid>
          <div className="about-overview__pair" data-pair="demo">
            <SeriesWeekPreview />
            <div className="about-overview__block">
              <h2 id="about-features-title" tabIndex={-1} className="about-overview__title">{bi("만드는 도구", "Tools")}</h2>
              <AboutFeatureShowcase features={ABOUT_CORE_FEATURES} label={bi("핵심 기능", "Core features")} />
            </div>
          </div>
        </section>

        <section aria-labelledby="about-how-title" className="about-overview__block about-overview__path">
          <div className="about-overview__path-head">
            <h2 id="about-how-title" tabIndex={-1} className="about-overview__title">{bi("한 화의 길", "One episode")}</h2>
            <Link href="/about/workflow" className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-fg-2 hover:text-fg hover:underline">
              {bi("자세히", "Details")}<ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <AboutWorkflowPipelineList locale={locale} steps={HOW_IT_WORKS} />
        </section>

        <div className="about-overview__pair" data-pair="start">
          <section aria-labelledby="about-audience-title" className="about-overview__block">
            <h2 id="about-audience-title" tabIndex={-1} className="about-overview__title">{bi("내 역할", "Your role")}</h2>
            <AboutAudienceRoleGrid locale={locale} activeRoleHref={activeRoleHref} audiences={AUDIENCES} />
          </section>

          <section aria-labelledby="about-explore-title" className="about-overview__block">
            <h2 id="about-explore-title" tabIndex={-1} className="about-overview__title">{bi("영상", "Films")}</h2>
            <PictureGrid label={bi("소개 영상", "Introduction films")} min="9rem">
              {EXPLORE_FILMS.map((film) => {
                const copy = bi(film.ko, film.en);
                return (
                  <PictureTile key={film.href} to={film.href} label={bi(film.short.ko, film.short.en)} note={film.time} description={`${copy.title}. ${copy.meta}`} ratio="wide" scene={film.scene} />
                );
              })}
            </PictureGrid>
          </section>
        </div>

        <section aria-labelledby="about-start-title" className="about-overview__block about-overview__next">
          <h2 id="about-start-title" className="sr-only">{bi("다음 단계", "Next steps")}</h2>
          <AboutJourneyPager current="/about" variant="quiet" className="about-overview__next-link" />
          <details className="about-overview__resources" {...resourceFold}>
            <summary>{bi("더 알아보기", "Learn more")}<span className="legal-fold__count">{MORE_LINKS.length + PROOF_CARDS.length}</span></summary>
            <label className="legal-scene__search mx-3 mb-2">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                data-testid="about-resource-search"
                value={resourceQuery}
                onChange={(event) => updateResourceQuery(event.target.value)}
                placeholder={bi("자료 찾기", "Find")}
                aria-label={bi("더 알아보기 자료 검색", "Filter explore resources")}
              />
            </label>
            {visibleMoreLinks.length === 0 ? <p className="my-3 text-sm text-fg-2 [word-break:keep-all]" role="status">
              {bi("찾는 자료가 없어요. 검색어를 줄여 봐요.", "No matching resources. Try a shorter search.")}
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
            <div data-testid="about-collab-proof-bridge" className="about-overview__proof">
              {PROOF_CARDS.map((card) => {
                const copy = bi(card.ko, card.en);
                const failed = failedProofSrcs.has(card.image);
                return (
                  <div key={card.href} className="grid content-start gap-2">
                    {failed ? (
                      <div
                        role="img"
                        aria-label={copy.title}
                        className="flex aspect-video w-full items-center justify-center rounded-lg bg-raised text-xs font-medium text-fg-2"
                      >
                        {copy.title}
                      </div>
                    ) : (
                      <img
                        src={card.image}
                        alt=""
                        width={1280}
                        height={720}
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setFailedProofSrcs((prev) => {
                            if (prev.has(card.image)) return prev;
                            const next = new Set(prev);
                            next.add(card.image);
                            return next;
                          })
                        }
                        className="aspect-video w-full rounded-lg object-cover"
                      />
                    )}
                    <h3 className="m-0 text-base font-bold text-fg">{copy.title}</h3>
                    <p className="m-0 text-sm leading-6 text-fg-2">{copy.body}</p>
                    <Link href={card.href} className="inline-flex min-h-11 items-center gap-1.5 justify-self-start text-sm font-bold text-fg underline underline-offset-4">
                      {copy.cta}<ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>
                );
              })}
            </div>
            <div className="px-3 pb-3"><ServiceFlowNext current="about" /></div>
          </details>
        </section>
      </div>
    </DocumentToneSurface>
  );
}
