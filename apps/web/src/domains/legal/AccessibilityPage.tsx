import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { Check, Download, Eye, Keyboard, Link2, MousePointer2, Move, Search, Smartphone, Sparkles } from "lucide-react";

import {
  buildAccessibilityPrinciplesCsv,
  downloadAccessibilityCsv,
  parseAccessibilityQueryParam,
} from "./accessibility-csv";
import { AccessibilityLab } from "./AccessibilityLab";
import { LegalRelatedDocs } from "./LegalDocTools";

import Link from "@/shared/navigation/router-link";
import { SectionArt } from "@/shared/components/section-art";
import { PageShell } from "@/shared/components/layout/PageShell";

import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccessibilityPage", ko, en);

const COPY = {
  ko: {
    eyebrow: "접근성 지원",
    title: "누구나 핵심 작업을 끝까지 할 수 있도록.",
    body: "툰스튜디오는 키보드, 터치, 펜, 화면 확대와 모션 감소 설정을 고려해 인터페이스를 설계합니다. 아래 내용은 현재 제품 지원 원칙과 알려진 범위를 설명합니다.",
    items: [
      ["키보드와 포커스", "주요 탐색과 대화상자는 키보드로 이동할 수 있어야 하며, 포커스는 항상 화면에서 보여야 합니다."],
      ["터치와 펜", "모바일의 주요 터치 대상은 최소 44 CSS px을 기준으로 하고, 손가락과 펜 입력이 충돌하지 않도록 검증합니다."],
      ["색상과 대비", "색상만으로 상태를 전달하지 않고 텍스트와 아이콘, 형태를 함께 씁니다."],
      ["모션 감소", "운영체제의 모션 감소 설정을 존중하고 장식 애니메이션을 줄입니다."],
      ["확대와 반응형", "텍스트 확대와 좁은 화면에서도 핵심 정보와 행동이 가려지지 않도록 구성합니다."],
      ["Studio 작업공간", "캔버스 바깥의 도구, 레이어, 메뉴와 대화상자 접근성을 우선 검증하며 전문 그래픽 조작의 대체 경로를 계속 확장합니다."],
    ],
    note: "접근성 문제가 작업을 막고 있다면 화면 이름과 사용 장치, 막힌 행동을 알려 주십시오. 알려 주신 재현 정보를 바탕으로 우선순위를 높여 고칩니다.",
    feedback: "접근성 문제 제보",
    help: "도움말 센터",
    guide: "접근성 있는 웹툰 만들기",
  },
  en: {
    eyebrow: "ACCESSIBILITY",
    title: "Core tasks should remain finishable for everyone.",
    body: "ToonStudio considers keyboard, touch, pen input, zoom and reduced-motion preferences. This page describes current product principles and known support boundaries.",
    items: [
      ["Keyboard & focus", "Primary navigation and dialogs should be keyboard reachable, with visible focus at all times."],
      ["Touch & pen", "Primary mobile targets use a 44 CSS px baseline and are tested to reduce conflicts between touch and pen input."],
      ["Color & contrast", "Status is not communicated by color alone; text, icons and shape provide redundant signals."],
      ["Reduced motion", "The interface respects reduced-motion preferences and suppresses decorative animation."],
      ["Zoom & responsive layout", "Important content and actions should remain available under text zoom and narrow viewports."],
      ["Studio workspace", "Accessibility is prioritized for tools, layers, menus and dialogs outside the canvas while alternative paths for specialist graphics interactions continue to expand."],
    ],
    note: "If an accessibility issue blocks a task, tell us the screen, device and blocked action. Reproducible reports are prioritized for fixes.",
    feedback: "Report an accessibility issue",
    help: "Help Center",
    guide: "Making webtoons accessible",
  },
} as const;

const ICONS = [Keyboard, MousePointer2, Eye, Move, Smartphone, Sparkles] as const;

export function AccessibilityPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseAccessibilityQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  const copy = bi((COPY).ko, (COPY).en);
  useDocumentTitle(bi("접근성", "Accessibility"));

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 80);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) {
      next.set("q", cleaned.trim());
    } else {
      next.delete("q");
    }
    setSearchParams(next, { replace: true });
  };

  const normalizedQuery = query.trim().toLowerCase();
  const indexedItems = copy.items
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) =>
      normalizedQuery ? `${entry[0]} ${entry[1]}`.toLowerCase().includes(normalizedQuery) : true,
    );

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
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
    const csv = buildAccessibilityPrinciplesCsv(
      indexedItems.map((item) => item.entry),
      locale,
    );
    downloadAccessibilityCsv(`toonstudio-accessibility-${locale}.csv`, csv);
  };

  return (
    <PageShell surfaceKind="legal">
      <header className="max-w-3xl">
        <p className="eyebrow text-accent">{copy.eyebrow}</p>
        <h1 className="mt-3 text-balance break-keep font-sans text-[clamp(2rem,6vw,3.25rem)] font-bold leading-[1.1] tracking-[-0.045em] text-fg">{copy.title}</h1>
        <p className="mt-4 text-sm leading-7 text-fg-2 sm:text-base">{copy.body}</p>
      </header>

      <SectionArt
        image="community"
        className="mt-8 aspect-[21/9] w-full rounded-3xl border border-line object-cover"
      />

      <div className="mt-8 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
        <label className="relative flex min-w-[220px] flex-1 items-center">
          <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            data-testid="accessibility-principle-search"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={bi("접근성 원칙 검색 (키보드, 터치, 대비…)", "Filter principles (keyboard, touch, contrast…)")}
            aria-label={bi("접근성 원칙 검색", "Filter accessibility principles")}
            className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none transition-colors focus:border-accent"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="accessibility-copy-link"
            onClick={() => void handleCopyLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copiedLink ? bi("주소 복사됨", "Link copied") : bi("접근성 주소 복사", "Copy link")}
          </button>
          <button
            type="button"
            data-testid="accessibility-export-csv"
            onClick={handleExportCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            <Download size={14} aria-hidden="true" />
            {bi("지원 원칙 CSV", "Export principles CSV")}
          </button>
        </div>
      </div>

      {indexedItems.length > 0 ? (
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {indexedItems.map(({ entry: [title, body], index }) => {
            const Icon = ICONS[index]!;
            return (
              <section key={title} className="rounded-2xl border border-line bg-card/70 p-5">
                <span className="grid size-10 place-items-center rounded-xl border border-line bg-panel text-accent"><Icon size={18} aria-hidden="true" /></span>
                <h2 className="mt-4 text-base font-bold text-fg">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-fg-3">{body}</p>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-line bg-card/70 p-5 text-sm text-fg-2">
          <p>{bi("검색어와 일치하는 접근성 원칙이 없습니다.", "No accessibility principles match your filter.")}</p>
          <button
            type="button"
            onClick={() => updateQuery("")}
            className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg hover:border-accent"
          >
            {bi("전체 원칙 보기", "Show all principles")}
          </button>
        </div>
      )}

      <AccessibilityLab />

      <section className="mt-8 rounded-2xl border border-accent/30 bg-accent-soft/30 p-5 sm:p-6">
        <p className="max-w-3xl text-sm leading-7 text-fg-2">{copy.note}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/feedback?type=bug&tag=accessibility" className="inline-flex min-h-11 items-center rounded-xl bg-accent px-4 text-sm font-bold text-on-accent">{copy.feedback}</Link>
          <Link href="/learn/accessibility" className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg-2 hover:border-line-strong hover:text-fg">{copy.guide}</Link>
          <Link href="/help" className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg-2 hover:border-line-strong hover:text-fg">{copy.help}</Link>
        </div>
      </section>

      <LegalRelatedDocs currentHref="/accessibility" />
    </PageShell>
  );
}
