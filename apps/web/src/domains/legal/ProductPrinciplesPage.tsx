import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Accessibility, Bot, Check, Download, FileText, FolderKanban, KeyRound, Link2, Lock, Pencil, Search, ShieldCheck } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { AboutJourneyPager } from "@/domains/marketing/public/intro-primitives";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import "./legal-scene.css";
import "./principle-tiles.css";
import { AboutSectionNav } from "./AboutSectionNav";
import { PRINCIPLE_LOOK } from "./principle-look";
import { DocumentToneSurface } from "./document-tone-surface";
import { useLegalHashDisclosure } from "./use-legal-hash-disclosure";
import { PRODUCT_DECISION_CHECKS, PRODUCT_PRINCIPLE_GROUPS } from "./product-principles";
import type { ProductPrinciple } from "./product-principles";
import { buildProductPrinciplesCsv, downloadProductPrinciplesCsv, parsePrinciplesQueryParam } from "./product-principles-csv";


const SCOPE = "domains.legal.ProductPrinciplesPage";


const IMPLEMENTATION_LINKS = [
  {
    href: "/production",
    icon: FolderKanban,
    ko: {
      title: "작품·회차 중심 연재 관리",
      body: "업무량 점수보다 담당 산출물, 마감, 의존 관계와 검수 상태를 연결합니다.",
      action: "연재 관리 보기",
    },
    en: {
      title: "Work- and episode-centred production",
      body: "Deliverables, deadlines, dependencies and review state matter more than activity scores.",
      action: "Open production",
    },
  },
  {
    href: "/studio/assets",
    icon: KeyRound,
    ko: {
      title: "사용 권리와 출처 확인",
      body: "상업 이용, 원본 전달, AI 참고·학습 여부와 출처 표기를 프로젝트 목적에 맞게 확인합니다.",
      action: "소재 권리 확인",
    },
    en: {
      title: "Rights and provenance checks",
      body: "Commercial use, source delivery, AI reference or training and attribution are checked against project intent.",
      action: "Review asset rights",
    },
  },
  {
    href: "/settings/ai",
    icon: Bot,
    ko: {
      title: "사용자가 선택하는 AI 연결",
      body: "개인 AI 연결과 키 보관, 공급자와 사용 범위를 한곳에서 관리하도록 구성합니다.",
      action: "AI 설정 보기",
    },
    en: {
      title: "User-controlled AI connections",
      body: "Personal AI connections, key storage, providers and usage scope are managed in one place.",
      action: "Open AI settings",
    },
  },
  {
    href: "/accessibility",
    icon: Accessibility,
    ko: {
      title: "접근성을 제품 기준으로",
      body: "키보드, 스크린 리더, 고대비, 모션 감소와 작은 화면 대응을 별도 부가 기능이 아닌 기본 품질로 다룹니다.",
      action: "접근성 기준 보기",
    },
    en: {
      title: "Accessibility as a product baseline",
      body: "Keyboard, screen reader, high-contrast, reduced-motion and small-screen support are treated as core quality.",
      action: "Review accessibility",
    },
  },
] as const;

/** 제품 결정 원칙. 약관·개인정보처리방침과는 별개다. */
export function ProductPrinciplesPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parsePrinciplesQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useLegalHashDisclosure();
  useDocumentTitle(bi("ToonStudio 제품 원칙 · 창작자의 흐름과 통제권", "ToonStudio product principles · Creative flow and creator control"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const next = new URLSearchParams(searchParams);
    if (query.trim()) next.set("q", query.trim());
    else next.delete("q");
    const qs = next.toString();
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
    downloadProductPrinciplesCsv(`toonstudio-product-principles-${locale}.csv`, buildProductPrinciplesCsv(PRODUCT_PRINCIPLE_GROUPS, locale));
  };

  const normalized = query.trim().toLowerCase();
  const principles = PRODUCT_PRINCIPLE_GROUPS.flatMap<ProductPrinciple>((group) => group.principles)
    .filter((principle) => !normalized || `${principle.ko.title} ${principle.ko.body} ${principle.ko.practice} ${principle.en.title} ${principle.en.body} ${principle.en.practice}`.toLowerCase().includes(normalized));
  const checks = bi(PRODUCT_DECISION_CHECKS.ko, PRODUCT_DECISION_CHECKS.en);

  const more: MoreItem[] = [
    { label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("원칙 주소 복사", "Copy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyLink() },
    { label: bi("12대 원칙 CSV", "Export 12 principles CSV"), icon: Download, onSelect: handleExportCsv },
    { label: bi("기술과 신뢰", "Technology and trust"), to: "/about/technology", icon: ShieldCheck },
    { label: bi("이용약관", "Terms"), to: "/terms", icon: FileText },
    { label: bi("개인정보처리방침", "Privacy"), to: "/privacy", icon: Lock },
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <div className="legal-scene">
        <SceneHead scene="build" title={bi("제품 원칙", "Principles")} titleId="principles-title" size="strip"
          corner={<AboutSectionNav variant="switch" />}
          action={{ label: bi("그려 보기", "Draw"), to: "/studio/new", icon: Pencil }}
          more={more} moreLabel={bi("더보기", "More")} />

        <PageExtra>
          <p className="m-0 font-bold text-fg">{bi("창작 흐름은 단순하게, 창작자의 통제권은 강하게.", "Simple creative flow. Strong creator control.")}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{bi("새 기능과 AI 연결, 협업 방식, 수익 모델을 정할 때 쓰는 열두 가지 제품 원칙입니다.", "Twelve principles we use to decide features, AI connections, collaboration and monetisation.")}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{bi("이 페이지는 약관이 아니라 제품 의사결정 기준입니다. 법적 권리와 개인정보 처리는 이용약관과 개인정보처리방침에서 확인할 수 있습니다.", "This page is a product decision standard, not a legal agreement. Binding terms and privacy practices live in the Terms of Service and Privacy Policy.")}</p>
        </PageExtra>
        <SurfaceTelemetryAudioHud
          testId="product-principles-telemetry-hud"
          audioButtonTestId="product-principles-telemetry-audio-btn"
          locale={locale}
          title={bi("제품 의사결정 원칙 구조", "Product decision principle architecture")}
          summaryBadge={query.trim() ? bi("키워드 필터 활성", "Filtered") : bi("12대 원칙", "12 principles")}
          segments={[
            { id: "groups", label: bi("원칙 묶음", "Groups"), value: PRODUCT_PRINCIPLE_GROUPS.length, tone: "accent" },
            { id: "principles", label: bi("세부 원칙", "Principles"), value: PRODUCT_PRINCIPLE_GROUPS.reduce((sum, g) => sum + g.principles.length, 0), tone: "good" },
            { id: "gates", label: bi("통과 질문", "Decision gates"), value: checks.length, tone: "cool" },
          ]}
        />

        <label className="legal-scene__search">
          <Search size={18} aria-hidden="true" />
          <input type="search" data-testid="principles-search" value={query} onChange={(event) => updateQuery(event.target.value)}
            placeholder={bi("AI, 출처, 접근성", "AI, rights")} aria-label={bi("제품 원칙 검색", "Filter product principles")} />
        </label>

        <section aria-labelledby="principles-groups-title">
          <h2 id="principles-groups-title" className="sr-only">{bi("네 묶음, 열두 가지 원칙", "Four groups, twelve principles")}</h2>
          {principles.length === 0 ? (
            <p role="status" className="flex flex-wrap items-center gap-3 text-sm text-fg-2">
              {bi("맞는 원칙이 없어요.", "No principles match.")}
              <button type="button" className="min-h-11 rounded-lg border border-line px-3 font-bold" onClick={() => updateQuery("")}>{bi("모두 보기", "Show all")}</button>
            </p>
          ) : null}
          <ol className="principle-tiles" aria-label={bi("제품 원칙", "Product principles")}>
            {principles.map((principle) => {
              const short = PRINCIPLE_LOOK[principle.id] ?? { scene: "together" as SceneId, ko: principle.ko.title, en: principle.en.title };
              const text = bi(principle.ko, principle.en);
              return (
                <li key={principle.id} id={`principle-${principle.id}`} className="min-w-0 scroll-mt-28">
                  <details className="principle-tile">
                    <summary>
                      <ScenePanel scene={short.scene} ratio="photo" playback="hover" decorative />
                      <span>{bi(short.ko, short.en)}</span>
                    </summary>
                    <div className="principle-tile__body">
                      <strong className="text-fg">{text.title}</strong>
                      <p>{text.body}</p>
                      <p><strong className="text-fg">{bi("제품 적용 기준", "Product practice")}</strong><br />{text.practice}</p>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="legal-scene__folds">
          <details className="legal-fold">
            <summary>{bi("원칙이 보이는 화면", "See it in the product")}<span className="legal-fold__count">{IMPLEMENTATION_LINKS.length}</span></summary>
            <ul>
              {IMPLEMENTATION_LINKS.map((item) => {
                const copy = bi(item.ko, item.en);
                return (
                  <li key={item.href}>
                    <item.icon size={18} aria-hidden="true" />
                    <span>
                      <strong>{copy.title}</strong>
                      <small>{copy.body}</small>
                      <Link href={item.href} className="inline-flex min-h-11 items-center">{copy.action}</Link>
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
          <details className="legal-fold">
            <summary id="decision-check-title">{bi("새 기능이 통과할 질문", "Questions every feature must pass")}<span className="legal-fold__count">{checks.length}</span></summary>
            <div className="legal-doc-fold__body text-sm leading-6 text-fg-2">
              <p className="mb-3">{bi("최신 기술이거나 기능 수를 늘린다는 이유만으로 우선하지 않습니다. 작품 완성과 창작자의 통제권에 실제로 도움이 되는지를 먼저 확인합니다.", "A feature is not prioritised merely because it is new technology or increases the feature count. It must help creators finish work while retaining control.")}</p>
              <ol className="list-decimal space-y-2 pl-5">
                {checks.map((check) => <li key={check}>{check}</li>)}
              </ol>
            </div>
          </details>
        </div>
        <AboutJourneyPager current="/about/principles" className="mt-2" />
      </div>
    </DocumentToneSurface>
  );
}
