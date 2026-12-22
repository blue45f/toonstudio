import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { BookOpen, Check, CircleHelp, Download, Eye, Keyboard, Link2, MessageSquarePlus, MousePointer2, Move, PanelTop, Search, Smartphone } from "lucide-react";

import {
  buildAccessibilityPrinciplesCsv,
  downloadAccessibilityCsv,
  parseAccessibilityQueryParam,
} from "./accessibility-csv";
import { AccessibilityLab } from "./AccessibilityLab";
import { LegalRelatedDocs } from "./LegalDocTools";
import "./legal-scene.css";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { PageShell } from "@/shared/components/layout/PageShell";

import { useDocumentTitle } from "@/shared/seo/use-document-title";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccessibilityPage", ko, en);

const COPY = {
  ko: {
    items: [
      ["키보드와 포커스", "주요 탐색과 대화상자는 키보드로 이동할 수 있어야 하며, 포커스는 항상 화면에서 보여야 합니다."],
      ["터치와 펜", "모바일의 주요 터치 대상은 최소 44 CSS px을 기준으로 하고, 손가락과 펜 입력이 충돌하지 않도록 검증합니다."],
      ["색상과 대비", "색상만으로 상태를 전달하지 않고 텍스트와 아이콘, 형태를 함께 씁니다."],
      ["모션 감소", "운영체제의 모션 감소 설정을 존중하고 장식 애니메이션을 줄입니다."],
      ["확대와 반응형", "텍스트 확대와 좁은 화면에서도 핵심 정보와 행동이 가려지지 않도록 구성합니다."],
      ["Studio 작업공간", "캔버스 바깥의 도구, 레이어, 메뉴와 대화상자 접근성을 우선 검증하며 전문 그래픽 조작의 대체 경로를 계속 확장합니다."],
    ],
    feedback: "문제 제보",
    help: "도움말 센터",
    guide: "접근성 있는 웹툰 만들기",
  },
  en: {
    items: [
      ["Keyboard & focus", "Primary navigation and dialogs should be keyboard reachable, with visible focus at all times."],
      ["Touch & pen", "Primary mobile targets use a 44 CSS px baseline and are tested to reduce conflicts between touch and pen input."],
      ["Color & contrast", "Status is not communicated by color alone; text, icons and shape provide redundant signals."],
      ["Reduced motion", "The interface respects reduced-motion preferences and suppresses decorative animation."],
      ["Zoom & responsive layout", "Important content and actions should remain available under text zoom and narrow viewports."],
      ["Studio workspace", "Accessibility is prioritized for tools, layers, menus and dialogs outside the canvas while alternative paths for specialist graphics interactions continue to expand."],
    ],
    feedback: "Report",
    help: "Help Center",
    guide: "Making webtoons accessible",
  },
} as const;

const ICONS = [Keyboard, MousePointer2, Eye, Move, Smartphone, PanelTop] as const;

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

  const more: MoreItem[] = [
    { id: "guide", label: copy.guide, to: "/learn/accessibility", icon: BookOpen },
    { id: "help", label: copy.help, to: "/help", icon: CircleHelp },
    { id: "copy", label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("접근성 주소 복사", "Copy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyLink() },
    { id: "csv", label: bi("지원 원칙 CSV", "Export principles CSV"), icon: Download, onSelect: handleExportCsv },
  ];

  return (
    <PageShell surfaceKind="legal">
      <div className="legal-scene !p-0">
        <SceneHead
          scene="together"
          size="hero"
          title={bi("접근성", "Accessibility")}
          action={{ label: copy.feedback, to: "/feedback?type=bug&tag=accessibility", icon: MessageSquarePlus }}
          more={more}
          moreLabel={bi("더보기", "More")}
        />

        <SurfaceTelemetryAudioHud
          className="mb-4"
          testId="accessibility-telemetry-hud"
          audioButtonTestId="accessibility-telemetry-audio-btn"
          locale={locale}
          title={bi("접근성 지원 원칙 분포", "Accessibility support principles")}
          summaryBadge={normalizedQuery ? bi("원칙 필터 활성", "Filter active") : bi("전체 6대 원칙", "6 core pillars")}
          segments={[
            { id: "matched", label: bi("일치 원칙", "Matched pillars"), value: indexedItems.length, tone: "good" },
            { id: "total", label: bi("전체 원칙", "Total pillars"), value: copy.items.length, tone: "accent" },
            { id: "filter", label: bi("검색 필터", "Query filter"), value: normalizedQuery ? 1 : 0, tone: "cool" },
          ]}
        />

        <AccessibilityLab />

        <details className="legal-fold" open={normalizedQuery ? true : undefined}>
          <summary>{bi("지원 원칙", "Principles")}</summary>
          <div className="legal-doc-fold__body">
            <label className="legal-scene__search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                data-testid="accessibility-principle-search"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                placeholder={bi("키보드, 터치, 대비", "Keyboard, touch")}
                aria-label={bi("접근성 원칙 검색", "Filter accessibility principles")}
              />
            </label>
            {indexedItems.length > 0 ? (
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {indexedItems.map(({ entry: [title, body], index }) => {
                  const Icon = ICONS[index]!;
                  return (
                    <section key={title} className="rounded-lg border border-line bg-card p-4">
                      <span className="grid size-10 place-items-center rounded-lg border border-line bg-panel text-accent"><Icon size={18} aria-hidden="true" /></span>
                      <h2 className="mt-3 text-base font-bold text-fg">{title}</h2>
                      <p className="mt-1 text-sm leading-6 text-fg-3">{body}</p>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-line bg-card p-4 text-sm text-fg-2">
                <p>{bi("검색어와 일치하는 접근성 원칙이 없습니다.", "No accessibility principles match your filter.")}</p>
                <button
                  type="button"
                  onClick={() => updateQuery("")}
                  className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3.5 text-xs font-bold text-fg hover:border-accent"
                >
                  {bi("전체 원칙 보기", "Show all principles")}
                </button>
              </div>
            )}
          </div>
        </details>

        <LegalRelatedDocs currentHref="/accessibility" />
      </div>
    </PageShell>
  );
}
