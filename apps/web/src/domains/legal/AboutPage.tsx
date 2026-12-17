import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Check, CirclePlay, Download, Film, Link2, Pencil, Search, Workflow } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { buildAboutOverviewCsv, downloadAboutOverviewCsv, parseAboutQueryParam, parseAboutRoleParam, type AboutCsvRow } from "./about-page-csv";
import { SeriesWeekPreview } from "@/domains/creator/public/series-week-preview";
import { AboutSectionNav } from "./AboutSectionNav";
import { DocumentToneSurface } from "./document-tone-surface";

import "@/domains/marketing/public/intro-panels.css";

const SCOPE = "domains.legal.AboutPage";

/** 첫 화면의 네 장면. 크기가 다른 칸으로 놓는다. */
const SCENES: readonly { scene: SceneId; href: string; ko: string; en: string; wide?: boolean }[] = [
  { scene: "draw", href: "/studio/canvas", ko: "그리기", en: "Draw", wide: true },
  { scene: "crew", href: "/production", ko: "이어 만들기", en: "Team up" },
  { scene: "press", href: "/studio/publish", ko: "연재", en: "Publish" },
  { scene: "lesson", href: "/learn", ko: "배우기", en: "Learn", wide: true },
];

/** 핵심 기능 다섯 가지. 모두 실제 작업공간으로 연결한다. */
const ABOUT_CORE_FEATURES = [
  { id: "drawing", image: "/brand/atelier-editorial/about-manuscript-start.webp", href: "/studio/canvas", secondary: "/studio/comic", ko: { title: "드로잉", body: "브러시·레이어·컷·말풍선을 한 캔버스에서", more: "컷툰 편집기" }, en: { title: "Drawing", body: "Brushes, layers, panels and balloons on one canvas", more: "Comic editor" } },
  { id: "three-d", image: "/assets/site-experience/site-art-v1/cards/nb-spatial-stage-640.webp", href: "/studio/assets/characters/new", secondary: "/studio/bg3d", ko: { title: "3D", body: "캐릭터 포즈와 3D 배경 구도를 컷에", more: "3D 배경 스튜디오" }, en: { title: "3D", body: "Character poses and 3D sets for the panel", more: "3D background studio" } },
  { id: "collaboration", image: "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp", href: "/production", secondary: "/production/projects/sample-project/overview", ko: { title: "협업", body: "회차별 담당·마감·수정 요청", more: "샘플 프로젝트" }, en: { title: "Team", body: "Owners, deadlines and revisions per episode", more: "Sample project" } },
  { id: "virtual-studio", image: "/brand/atelier-editorial/about-manuscript-together.webp", href: "/studio/space", secondary: "/collaborate", ko: { title: "가상 작업실", body: "내 캐릭터로 걷고 만나는 공간", more: "함께할 사람" }, en: { title: "Virtual studio", body: "Walk and meet as your character", more: "Find collaborators" } },
  { id: "ai", image: "/brand/atelier-editorial/about-manuscript-story.webp", href: "/studio/ai-lab", secondary: "/about/principles", ko: { title: "AI 보조", body: "고르고 적용하는 건 창작자", more: "AI 원칙" }, en: { title: "AI assist", body: "The creator chooses what to apply", more: "AI principle" } },
] as const;

/** 다섯 기둥. */
const ABOUT_PILLARS = [
  { href: "/studio", ko: "창작·작화", en: "Create & Draw" },
  { href: "/studio/bg3d", ko: "3D 무대", en: "3D Stage" },
  { href: "/market", ko: "소재 마켓", en: "Asset Market" },
  { href: "/production", ko: "연재 협업", en: "Series & Team" },
  { href: "/discover", ko: "독자 발견", en: "Discovery" },
] as const;

/** 한 작품이 지나는 다섯 단계. */
const HOW_IT_WORKS = [
  { href: "/story-lab", ko: { title: "기획·콘티", output: "인물표·시놉시스" }, en: { title: "Plan", output: "Cast · synopsis" } },
  { href: "/studio/bg3d", ko: { title: "3D·소재", output: "3D 배경·소재" }, en: { title: "3D & assets", output: "Sets · references" } },
  { href: "/create", ko: { title: "작화·식자", output: "컷·선화·말풍선" }, en: { title: "Draw & letter", output: "Panels · balloons" } },
  { href: "/production", ko: { title: "검수·협업", output: "마감·수정 요청" }, en: { title: "Review", output: "Deadlines · revisions" } },
  { href: "/studio/publish", ko: { title: "출고·발견", output: "연재처 규격 원고" }, en: { title: "Export", output: "Platform-ready pages" } },
] as const;

/** 역할별 시작점. */
const AUDIENCES = [
  { href: "/story-lab", ko: "스토리 작가", en: "Story writers" },
  { href: "/create", ko: "1인 작가", en: "Solo creators" },
  { href: "/production", ko: "제작팀", en: "Production teams" },
  { href: "/learn", ko: "입문자", en: "Beginners" },
  { href: "/discover", ko: "독자", en: "Readers" },
] as const;

const AUDIENCE_HREFS = AUDIENCES.map((item) => item.href);

const EXPLORE_FILMS = [
  { href: "/product-tour", poster: "/brand/toonstudio-product-tour-poster.jpg", ko: "제품 투어", en: "Product tour", time: "9:18" },
  { href: "/brand-film", poster: "/brand/toonstudio-film-poster.jpg", ko: "브랜드 필름", en: "Brand film", time: "0:24" },
] as const;

/** 읽을거리. 기술 자료로 이어지는 본문 링크는 여기뿐이다. */
const MORE_LINKS = [
  { href: "/features", ko: "전체 기능 보기", en: "All features at a glance" },
  { href: "/promo-library", ko: "홍보 영상 자료실 (204편)", en: "Promo video library (204 clips)" },
  { href: "/showcase/promo", ko: "작품 홍보 영상 만들기", en: "Make a promo for my work" },
  { href: "/about/technology/videos", ko: "기술 영상 제작 구조", en: "Engineering video system" },
  { href: "/about/technology/architecture", ko: "기술 아키텍처 해설", en: "Architecture guide" },
  { href: "/about/technology/story", ko: "기술 제작 스토리", en: "Engineering story" },
  { href: "/about/technology/deck", ko: "기술 발표 모드", en: "Engineering presentation mode" },
  { href: "/about/technology/atlas", ko: "기술 도감", en: "Technology atlas" },
  { href: "/help", ko: "저장·복구 도움말", en: "Saving and recovery help" },
  { href: "/about/data", ko: "데이터 출처", en: "Data sources" },
  { href: "/ir", ko: "IR · 투자 소개", en: "IR · Investor brief" },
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
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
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
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`);
        setCopiedLink(true);
      }
    } catch {
      setCopiedLink(false);
    }
  };

  const handleExportCsv = () => {
    const rows: AboutCsvRow[] = [
      ...ABOUT_CORE_FEATURES.map((item) => ({ category: locale === "en" ? "Core Feature" : "핵심 기능", title: item[locale].title, detail: item[locale].body, href: item.href })),
      ...HOW_IT_WORKS.map((step) => ({ category: locale === "en" ? "Workflow Stage" : "제작 단계", title: step[locale].title, detail: step[locale].output, href: step.href })),
      ...AUDIENCES.map((aud) => ({ category: locale === "en" ? "Role Entry" : "역할별 시작점", title: aud[locale], detail: aud.href, href: aud.href })),
      ...visibleMoreLinks.map((link) => ({ category: locale === "en" ? "Resource" : "참고 자료", title: link[locale], detail: link.href, href: link.href })),
    ];
    downloadAboutOverviewCsv(`toonstudio-about-overview-${locale}.csv`, buildAboutOverviewCsv(rows, locale));
  };

  const more: MoreItem[] = [
    { label: bi("9분 18초 제품 투어 보기", "Watch the 9-minute 18-second tour"), to: "/product-tour", icon: CirclePlay },
    { label: bi("브랜드 필름", "Brand film"), to: "/brand-film", icon: Film },
    { label: bi("만드는 길", "How it's made"), to: "/about/workflow", icon: Workflow },
    { label: copiedLink ? bi("소개 주소 복사됨", "Link copied") : bi("소개 주소 복사", "Copy about link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyAboutLink() },
    { label: bi("서비스 구성 CSV", "Export overview CSV"), icon: Download, onSelect: handleExportCsv },
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className="intro-page">
        <SceneHead
          scene="door"
          title={bi("툰스튜디오", "ToonStudio")}
          titleId="about-title"
          corner={<AboutSectionNav />}
          action={{ label: bi("그려 보기", "Draw"), to: "/studio/new", icon: Pencil }}
          more={more}
          moreLabel={bi("더보기", "More")}
        />

        <section aria-labelledby="about-scenes-title">
          <h2 id="about-scenes-title" className="sr-only">{bi("툰스튜디오에서 하는 일", "What you do here")}</h2>
          <div className="intro-panels" role="group" aria-label={bi("네 장면", "Four scenes")}>
            {SCENES.map((item) => (
              <PictureTile key={item.scene} to={item.href} scene={item.scene} label={bi(item.ko, item.en)} ratio={item.wide ? "wide" : "square"} className={item.wide ? "intro-panels__wide" : undefined} />
            ))}
          </div>
        </section>

        <section aria-labelledby="about-detail-title">
          <h2 id="about-detail-title" className="sr-only">{bi("자세한 소개", "Details")}</h2>
          <details className="intro-more" data-testid="about-details">
            <summary>{bi("자세히", "Details")}</summary>
            <div className="intro-more__body">
              <SeriesWeekPreview />
              <PictureGrid label={bi("핵심 기능", "Core features")} min="10rem">
                {ABOUT_CORE_FEATURES.map((item) => (
                  <PictureTile key={item.id} to={item.href} label={item[locale].title} description={item[locale].body}
                    art={<img src={item.image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />} />
                ))}
              </PictureGrid>
              <ul className="intro-links" aria-label={bi("기능 이어서 열기", "More feature screens")}>
                {ABOUT_CORE_FEATURES.map((item) => (
                  <li key={item.secondary}><Link href={item.secondary}>{item[locale].more}<ArrowRight size={13} className="ml-auto" aria-hidden="true" /></Link></li>
                ))}
              </ul>
              <ol className="intro-links" aria-label={bi("작품이 지나는 다섯 단계", "Five stages of a work")}>
                {HOW_IT_WORKS.map((step, index) => (
                  <li key={step.href + index}><Link href={step.href}><span className="tabular-nums text-fg-3">{index + 1}</span>{step[locale].title}<span className="ml-auto text-xs text-fg-3">{step[locale].output}</span></Link></li>
                ))}
              </ol>
              <ul className="intro-links" aria-label={bi("역할별 시작점", "Start by role")}>
                {AUDIENCES.map((aud) => (
                  <li key={aud.href}><Link href={aud.href} aria-current={activeRoleHref === aud.href ? "true" : undefined}>{aud[locale]}<ArrowRight size={13} className="ml-auto" aria-hidden="true" /></Link></li>
                ))}
              </ul>
              <ul className="intro-links" aria-label={bi("툰스튜디오 5대 기둥", "ToonStudio five pillars")}>
                {ABOUT_PILLARS.map((pillar) => (
                  <li key={pillar.href}><Link href={pillar.href}>{pillar[locale]}<ArrowRight size={13} className="ml-auto" aria-hidden="true" /></Link></li>
                ))}
              </ul>
              <PictureGrid label={bi("소개 영상", "Introduction films")} min="12rem">
                {EXPLORE_FILMS.map((film) => (
                  <PictureTile key={film.href} to={film.href} label={film[locale]} note={film.time} ratio="wide"
                    art={<img src={film.poster} alt="" loading="lazy" decoding="async" className="size-full object-cover" />} />
                ))}
              </PictureGrid>
              <ul className="intro-links" data-testid="about-collab-proof-bridge" aria-label={bi("비교와 파일럿", "Compare and pilot")}>
                <li><Link href="/compare/studio#ai-collab-compare">{bi("협업·승인 비교", "Collaboration compare")}</Link></li>
                <li><Link href="/production#team-pilot-demand">{bi("2주 파일럿 남기기", "Team pilot demand")}</Link></li>
              </ul>
            </div>
          </details>
        </section>

        <section aria-labelledby="about-explore-title">
          <h2 id="about-explore-title" className="sr-only">{bi("더 알아보기", "Learn more")}</h2>
          <details className="intro-more about-overview__resources" open={trimmedQuery ? true : undefined}>
            <summary>{bi("더 알아보기", "Learn more")}</summary>
            <div className="intro-more__body">
              <label className="relative flex items-center">
                <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
                <input type="search" data-testid="about-resource-search" value={resourceQuery} onChange={(event) => updateResourceQuery(event.target.value)}
                  placeholder={bi("자료 찾기", "Filter")} aria-label={bi("더 알아보기 자료 검색", "Filter explore resources")}
                  className="min-h-11 w-full rounded-lg border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none focus:border-accent" />
              </label>
              {visibleMoreLinks.length === 0 ? <p className="text-sm text-fg-2" role="status">{bi("찾는 자료가 없어요.", "No matching resources.")}</p> : null}
              <ul className="intro-links" aria-label={bi("더 알아보기", "Learn more")}>
                {visibleMoreLinks.map((link) => (
                  <li key={link.href}><Link href={link.href}>{bi(link.ko, link.en)}<ArrowRight size={13} className="ml-auto shrink-0" aria-hidden="true" /></Link></li>
                ))}
              </ul>
            </div>
          </details>
        </section>
      </Container>
    </DocumentToneSurface>
  );
}
