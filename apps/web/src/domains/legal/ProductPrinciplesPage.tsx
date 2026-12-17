import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Accessibility, Bot, Check, Download, FileText, FolderKanban, KeyRound, Link2, Lock, Pencil, Search, ShieldCheck } from "lucide-react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { Container } from "@/shared/components/section";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { AboutSectionNav } from "./AboutSectionNav";
import { DocumentToneSurface } from "./document-tone-surface";
import { PRODUCT_DECISION_CHECKS, PRODUCT_PRINCIPLE_GROUPS } from "./product-principles";
import { buildProductPrinciplesCsv, downloadProductPrinciplesCsv, parsePrinciplesQueryParam } from "./product-principles-csv";

import "@/domains/marketing/public/intro-panels.css";

const SCOPE = "domains.legal.ProductPrinciplesPage";

/** 원칙마다 장면 하나와 여섯 글자 이하 이름. 자세한 글은 펼침 안에 있다. */
const SHORT: Readonly<Record<string, { scene: SceneId; ko: string; en: string }>> = {
  "one-studio": { scene: "desk", ko: "한 작업실", en: "One studio" },
  "workflow-first": { scene: "signpost", ko: "할 일 먼저", en: "Task first" },
  "professional-and-clear": { scene: "brushes", ko: "깊고 쉽게", en: "Deep & clear" },
  "creator-control": { scene: "key", ko: "내 작품", en: "Your work" },
  "ai-assistance": { scene: "wand", ko: "AI는 보조", en: "AI assists" },
  "open-portability": { scene: "basket", ko: "파일은 내것", en: "Your files" },
  "coordination-not-surveillance": { scene: "pinboard", ko: "감시 없이", en: "No watching" },
  "sustainable-production": { scene: "sunset", ko: "오래 가게", en: "Sustainable" },
  "platform-neutral": { scene: "harbor", ko: "어디든 연재", en: "Any platform" },
  "transparent-revenue": { scene: "stall", ko: "쉬운 요금", en: "Clear fees" },
  "safe-community": { scene: "together", ko: "안전한 모임", en: "Safe space" },
  "accessible-by-default": { scene: "signpost", ko: "모두 쓰게", en: "For all" },
};

const IMPLEMENTATION_LINKS = [
  { href: "/production", icon: FolderKanban, ko: "제작 관리 보기", en: "Open production" },
  { href: "/studio/assets", icon: KeyRound, ko: "소재 권리 확인", en: "Review asset rights" },
  { href: "/settings/ai", icon: Bot, ko: "AI 설정 보기", en: "Open AI settings" },
  { href: "/accessibility", icon: Accessibility, ko: "접근성 기준 보기", en: "Review accessibility" },
] as const;

/** 제품 결정 원칙. 약관·개인정보처리방침과는 별개다. */
export function ProductPrinciplesPage() {
  const bi = useBilingualLocalizer(SCOPE);
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parsePrinciplesQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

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
  const principles = PRODUCT_PRINCIPLE_GROUPS.flatMap((group) => group.principles)
    .filter((principle) => !normalized || `${principle.ko.title} ${principle.ko.body} ${principle.ko.practice} ${principle.en.title} ${principle.en.body} ${principle.en.practice}`.toLowerCase().includes(normalized));
  const checks = bi(PRODUCT_DECISION_CHECKS.ko, PRODUCT_DECISION_CHECKS.en);

  const more: MoreItem[] = [
    { label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("원칙 주소 복사", "Copy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyLink() },
    { label: bi("12대 원칙 CSV", "Export 12 principles CSV"), icon: Download, onSelect: handleExportCsv },
    { label: bi("새 작품 시작하기", "Start a new work"), to: "/studio/new", icon: Pencil },
    { label: bi("기술과 신뢰", "Technology and trust"), to: "/about/technology", icon: ShieldCheck },
    ...IMPLEMENTATION_LINKS.map((item) => ({ label: bi(item.ko, item.en), to: item.href, icon: item.icon })),
    { label: bi("이용약관", "Terms"), to: "/terms", icon: FileText },
    { label: bi("개인정보처리방침", "Privacy"), to: "/privacy", icon: Lock },
  ];

  return (
    <DocumentToneSurface kind="explanation">
      <Container size="wide" className="intro-page">
        <SceneHead scene="together" title={bi("약속", "Principles")} titleId="principles-title" size="strip"
          corner={<AboutSectionNav />} more={more} moreLabel={bi("더보기", "More")}>
          <label className="relative flex min-w-0 items-center">
            <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
            <input type="search" data-testid="principles-search" value={query} onChange={(event) => updateQuery(event.target.value)}
              placeholder={bi("찾기", "Filter")} aria-label={bi("제품 원칙 검색", "Filter product principles")}
              className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none focus:border-accent" />
          </label>
        </SceneHead>

        <section aria-labelledby="principles-groups-title">
          <h2 id="principles-groups-title" className="sr-only">{bi("열두 가지 원칙", "Twelve principles")}</h2>
          {principles.length === 0 ? (
            <p role="status" className="flex flex-wrap items-center gap-3 text-sm text-fg-2">
              {bi("맞는 원칙이 없어요.", "No principles match.")}
              <button type="button" className="min-h-11 rounded-lg border border-line px-3 font-bold" onClick={() => updateQuery("")}>{bi("모두 보기", "Show all")}</button>
            </p>
          ) : null}
          <ol className="intro-panels" data-cols="4" aria-label={bi("제품 원칙", "Product principles")}>
            {principles.map((principle, index) => {
              const short = SHORT[principle.id] ?? { scene: "together" as SceneId, ko: principle.ko.title, en: principle.en.title };
              const text = bi(principle.ko, principle.en);
              return (
                <li key={principle.id} id={`principle-${principle.id}`} className={index % 5 === 0 ? "intro-panels__wide min-w-0" : "min-w-0"}>
                  <details className="intro-more h-full overflow-hidden">
                    <summary className="!grid !p-0">
                      <ScenePanel scene={short.scene} ratio={index % 5 === 0 ? "wide" : "square"} playback="hover" decorative />
                      <span className="px-3 py-2">{bi(short.ko, short.en)}</span>
                    </summary>
                    <div className="intro-more__body !gap-2 pt-1 text-sm leading-6 text-fg-2">
                      <strong className="text-fg">{text.title}</strong>
                      <span>{text.body}</span>
                      <span><strong className="text-fg">{bi("화면에서", "In product")}</strong> · {text.practice}</span>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>

        <details className="intro-more" aria-labelledby="decision-check-title">
          <summary id="decision-check-title">{bi("여섯 가지 질문", "Six questions")}</summary>
          <ol className="intro-more__body list-decimal pl-9 text-sm leading-6 text-fg-2">
            {checks.map((check) => <li key={check}>{check}</li>)}
          </ol>
        </details>

        <details className="intro-more">
          <summary>{bi("약관과 다른 점", "Not the terms")}</summary>
          <div className="intro-more__body text-sm leading-6 text-fg-2">
            <span>{bi("제품을 정하는 기준이에요. 법적 권리와 개인정보는 약관에 있어요.", "A product standard, not a legal agreement.")}</span>
            <span className="flex flex-wrap gap-4">
              <Link href="/terms" className="inline-flex min-h-11 items-center font-bold underline">{bi("이용약관", "Terms")}</Link>
              <Link href="/privacy" className="inline-flex min-h-11 items-center font-bold underline">{bi("개인정보처리방침", "Privacy")}</Link>
            </span>
          </div>
        </details>
      </Container>
    </DocumentToneSurface>
  );
}
