import { ArrowLeft, ArrowRight, Check, ChevronRight, Download, Link2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";

import {
  buildSitemapHubCsv,
  downloadSitemapHubCsv,
  parseSitemapHubGroupParam,
  parseSitemapHubQueryParam,
} from "./sitemap-hub-csv";

import {
  SITE_NAVIGATION_GROUPS,
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  siteNavigationText,
  type SiteNavigationItem,
} from "@/shared/components/site-navigation";
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { SitePurposeGraphic } from "@/shared/components/SiteMenuDestinations";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./sitemap-menu.css";

const DIRECTORY_QUERY_KEYS = new Set([
  "menu", "product", "purpose", "maturity", "access", "device", "tier", "saved",
]);

const VALID_HUB_GROUP_IDS = SITE_NAVIGATION_GROUPS.map((g) => g.id);

const CHOSEONG_TABLE = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

function toKoreanChoseong(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      out += CHOSEONG_TABLE[Math.floor((code - 0xac00) / 588)] ?? "";
    } else if (code !== 0x20) {
      out += text[i]?.toLowerCase() ?? "";
    }
  }
  return out;
}

interface ExtraProEntry {
  readonly id: string;
  readonly groupId: string;
  readonly href: string;
  readonly ko: string;
  readonly en: string;
  readonly koDesc: string;
  readonly enDesc: string;
  readonly synonyms: string;
}

const EXTRA_PRO_ENTRIES: readonly ExtraProEntry[] = [
  {
    id: "pro-brush-lab",
    groupId: "create",
    href: "/studio/assets/brushes/new",
    ko: "브러시 만들기",
    en: "Make a brush",
    koDesc: "필압 곡선·텍스처·간격을 정하고 시험해 보기",
    enDesc: "Set pressure curves, textures and spacing, then try it",
    synonyms: "브러시 펜선 말풍선 톤 깎기 wgsl ㅂㄹㅅ ㅁㅍㅅ",
  },
  {
    id: "pro-import-psd",
    groupId: "create",
    href: "/studio/import",
    ko: "원고 가져오기 (PSD · 클튜)",
    en: "Import Manuscript (PSD · Clip)",
    koDesc: "포토샵·클립스튜디오 레이어 보존 열기",
    enDesc: "Layer-preserving PSD and archive import",
    synonyms: "포토샵 클튜 파일 열기 psd clip",
  },
  {
    id: "pro-export-slice",
    groupId: "publish",
    href: "/studio/export",
    ko: "세로 조각 · PSD 내보내기",
    en: "Vertical Slice & PSD Export",
    koDesc: "연재 규격에 맞춰 나눠 내보내기",
    enDesc: "Platform slice export and PSD packaging",
    synonyms: "세로 조각 출고 다운로드 png psd",
  },
  {
    id: "pro-ai-director",
    groupId: "create",
    href: "/studio/ai-lab",
    ko: "AI 구도 · 연출 도우미",
    en: "AI Framing & Direction Helper",
    koDesc: "대본 컷 배분 · 카메라 앵글 제안",
    enDesc: "Script panel split and camera framing",
    synonyms: "콘티 대본 구도 연출 ai",
  },
  {
    id: "pro-fit-lab",
    groupId: "grow",
    href: "/market/fit",
    ko: "원고 위 소재 시험",
    en: "Try assets on a page",
    koDesc: "받기 전에 브러시·3D 배경을 내 원고에 얹어 보기",
    enDesc: "Test brushes and 3D assets on your page",
    synonyms: "소재 테스트 호환성 라이선스 fit lab",
  },
  {
    id: "pro-ai-keys",
    groupId: "personal",
    href: "/settings/ai",
    ko: "내 AI 키 · 클라우드 연동",
    en: "AI Keys & Cloud Connection",
    koDesc: "내 AI 키와 백업 저장소 관리",
    enDesc: "Manage your own AI keys and backup storage",
    synonyms: "api 키 설정 클라우드 백업 byok",
  },
  {
    id: "pro-integrations-guide",
    groupId: "grow",
    href: "/integrations",
    ko: "외부 도구 연결 안내",
    en: "Connecting other tools",
    koDesc: "AI 에이전트·명령줄·로컬 AI에서 툰스튜디오를 쓰는 방법",
    enDesc: "Use ToonStudio from AI agents, the command line and local AI",
    synonyms: "mcp cli 스킬 skill 플러그인 plugin ollama 로컬 gpu npx blender tripo meshy 연동",
  },
  {
    id: "pro-devices-hub",
    groupId: "create",
    href: "/devices",
    ko: "보조 기기 연결",
    en: "Connect other devices",
    koDesc: "태블릿·휴대폰·페달·다이얼을 보조 입력으로 쓰기",
    enDesc: "Use a tablet, phone, pedal or dial as extra input",
    synonyms: "보조기기 기기 허브 타블렛 아이패드 페달 midi gpu 유휴 devices",
  },
  {
    id: "pro-watch-companion",
    groupId: "create",
    href: "/watch",
    ko: "스마트워치로 조작",
    en: "Smartwatch controls",
    koDesc: "워치에서 브러시 크기·확대·되돌리기 조작",
    enDesc: "Change brush size, zoom and undo from a watch",
    synonyms: "스마트워치 워치 애플워치 갤럭시워치 크라운 watch wearable",
  },
];

const ROUTE_SYNONYMS: Readonly<Record<string, string>> = {
  "/studio/comic": "드로잉 펜 선화 말풍선 컷 분할 원근 자 벡터 지우개 손떨림 보정",
  "/studio/bg3d": "3D 배경 선화 추출 카메라 소실점 blender glb",
  "/studio/assets/characters/new": "3D 캐릭터 작업실 셰이퍼 쉐이퍼 포즈 등신대 얼굴 체형 vrm",
  "/production": "협업 팀원 초대 역할 권한 공동 작업 핀 댓글 검수 승인 수정 이력 복원",
  "/market": "소재 마켓 브러시 스크린톤 상업용 무료 no-ai",
  "/my": "내 공간 서재 정산 알림 최근 작업",
  "/settings": "환경설정 테마 단축키 백업 언어",
  "/about/technology": "기술 문서 인프라 서버 분산 무료 클라우드플레어 infrastructure 벤치마크 비교 성능 브러시 필터 benchmark compare 3d 벤치마크 포즈 배경 비교 3d-benchmarks ai 벤치마크 생성 인공지능 비교 ai-benchmarks 협업 리뷰 벤치마크 비교 collab-benchmarks 소재 마켓 벤치마크 비교 market-benchmarks 가상 오피스 벤치마크 메타버스 비교 virtual-office-benchmarks 스토리 세계관 바이블 콘티 ㅅㅌㄹ 벤치마크 story-benchmarks 식자 말풍선 효과음 sfx 현지화 번역 ㅅㅈ lettering-benchmarks 출판 슬라이싱 저작권 프리플라이트 bom c2pa ㅊㅍ publish-benchmarks 성능 오프라인 멀티기기 로컬 gpu wasm64 webgpu ollama runtime-benchmarks 수익화 정산 수수료 멤버십 팬덤 ip 딜룸 monetization-benchmarks 자동화 오토파일럿 원클릭 매크로 배치 ㅈㄷㅎ automation-benchmarks",
};

function useLegacyDirectoryTarget(): string | null {
  const { search, hash } = useLocation();
  const hasFilter = [...new URLSearchParams(search).keys()].some((key) => DIRECTORY_QUERY_KEYS.has(key));
  return hasFilter || hash.startsWith("#sitemap-") ? `/sitemap/all${search}${hash}` : null;
}

function MenuDestination({ item }: { readonly item: SiteNavigationItem }) {
  const locale = useI18n((state) => state.lang);
  const Icon = item.icon;
  return <Link href={item.href} aria-label={siteNavigationText(item.label, locale)} className="sitemap-menu-destination">
    <Icon size={21} aria-hidden="true" />
    <span><strong>{siteNavigationText(item.label, locale)}</strong><small>{siteNavigationText(item.description, locale)}</small></span>
    <ChevronRight size={18} aria-hidden="true" />
  </Link>;
}

export function SitemapPage() {
  const bt = useBilingual("SitemapPage");
  const locale = useI18n((state) => state.lang);
  const langKey: "ko" | "en" = locale === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(() => parseSitemapHubQueryParam(searchParams.get("q")));
  const [activeGroupId, setActiveGroupId] = useState<string>(() =>
    parseSitemapHubGroupParam(searchParams.get("group"), VALID_HUB_GROUP_IDS),
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const legacyTarget = useLegacyDirectoryTarget();

  const syncHubUrl = (nextQuery: string, nextGroup: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextQuery.trim()) next.set("q", nextQuery.trim());
    else next.delete("q");
    if (nextGroup && nextGroup !== "all") next.set("group", nextGroup);
    else next.delete("group");
    setSearchParams(next, { replace: true });
  };

  const updateSearchQuery = (nextValue: string) => {
    setSearchQuery(nextValue);
    syncHubUrl(nextValue, activeGroupId);
  };

  const updateActiveGroup = (nextGroup: string) => {
    setActiveGroupId(nextGroup);
    syncHubUrl(searchQuery, nextGroup);
  };

  const resetHubFilters = () => {
    setSearchQuery("");
    setActiveGroupId("all");
    syncHubUrl("", "all");
  };

  const normalizedQuery = searchQuery.trim().toLowerCase().replace(/\s+/gu, "");
  const filteredGroups = useMemo(() => {
    return SITE_NAVIGATION_GROUPS
      .filter((group) => activeGroupId === "all" || group.id === activeGroupId)
      .map((group) => {
        const baseCards = group.items.map((navItem) => ({
          id: navItem.id,
          href: navItem.href,
          title: siteNavigationText(navItem.label, locale),
          desc: siteNavigationText(navItem.description, locale),
          synonyms: `${navItem.label.ko} ${navItem.label.en} ${navItem.description.ko} ${ROUTE_SYNONYMS[navItem.href] ?? ""}`,
        }));
        const extraCards = EXTRA_PRO_ENTRIES
          .filter((extra) => extra.groupId === group.id && !baseCards.some((card) => card.href === extra.href))
          .map((extra) => ({
            id: extra.id,
            href: extra.href,
            title: locale === "en" ? extra.en : extra.ko,
            desc: locale === "en" ? extra.enDesc : extra.koDesc,
            synonyms: `${extra.ko} ${extra.en} ${extra.koDesc} ${extra.synonyms}`,
          }));
        const allCards = [...baseCards, ...extraCards];
        const matched = !normalizedQuery
          ? allCards
          : allCards.filter((card) => {
              const haystack = `${card.title} ${card.desc} ${card.href} ${card.synonyms}`
                .toLowerCase()
                .replace(/\s+/gu, "");
              return haystack.includes(normalizedQuery) || toKoreanChoseong(haystack).includes(normalizedQuery);
            });
        return { group, cards: matched };
      })
      .filter((entry) => entry.cards.length > 0);
  }, [activeGroupId, locale, normalizedQuery]);

  const handleCopyHubLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("q", searchQuery.trim());
    if (activeGroupId !== "all") params.set("group", activeGroupId);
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

  const handleExportHubCsv = () => {
    const rows = filteredGroups.flatMap(({ group, cards }) =>
      cards.map((card) => ({
        groupTitle: siteNavigationText(group.label, locale),
        title: card.title,
        description: card.desc,
        href: card.href,
      })),
    );
    downloadSitemapHubCsv(
      `toonstudio-sitemap-hub-${langKey}.csv`,
      buildSitemapHubCsv(rows, langKey),
    );
  };

  if (legacyTarget) return <Navigate to={legacyTarget} replace />;

  return <div className="sitemap-menu-page" data-sitemap-view="hub">
    <header className="sitemap-menu-header">
      <h1>{bt("무엇을 하고 싶으세요?", "What would you like to do?")}</h1>
      <p>{bt("기능 이름이나 초성으로 찾아 바로 열어요.", "Find any feature by name or keyword and open it.")}</p>
    </header>

    <nav className="sitemap-menu-start" aria-label={bt("바로 시작", "Quick start")}>
      <MenuDestination item={SITE_NAVIGATION_ITEMS.make} />
      <MenuDestination item={SITE_NAVIGATION_ITEMS.studio} />
    </nav>

    <div className="sitemap-v4-toolbar">
      <label className="sitemap-v4-search-box">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => updateSearchQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              resetHubFilters();
            }
          }}
          data-testid="sitemap-inline-search"
          aria-label={bt("기능 찾기", "Find a feature")}
          placeholder={bt(
            "예: 말풍선, ㅁㅍㅅ, 3D 배경, 팀원 초대",
            "e.g. balloon, 3D stage, invite",
          )}
        />
      </label>

      <OpenSearchButton className="sitemap-menu-search min-h-11" aria-label={bt("메뉴 이름으로 검색", "Search by menu name")}>
        <Search size={18} aria-hidden="true" />
        <span>{bt("메뉴 이름으로 검색", "Search by menu name")}</span>
      </OpenSearchButton>
    </div>

    <div className="mt-2.5 flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="sitemap-hub-copy-link"
        onClick={() => void handleCopyHubLink()}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
      >
        {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
        {copiedLink ? bt("주소 복사됨", "Link copied") : bt("메뉴 필터 주소 복사", "Copy menu link")}
      </button>
      <button
        type="button"
        data-testid="sitemap-hub-export-csv"
        onClick={handleExportHubCsv}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
      >
        <Download size={14} aria-hidden="true" />
        {bt("목적별 메뉴 CSV", "Export menu CSV")}
      </button>
    </div>

    <div
      role="group"
      aria-label={bt("목적으로 거르기", "Filter by purpose")}
      className="sitemap-v4-chips"
    >
      <button
        type="button"
        aria-pressed={activeGroupId === "all"}
        onClick={() => updateActiveGroup("all")}
        className={activeGroupId === "all" ? "sitemap-v4-chip is-active min-h-11" : "sitemap-v4-chip min-h-11"}
      >
        {bt("전체", "All")}
      </button>
      {SITE_NAVIGATION_GROUPS.map((group) => (
        <button
          key={group.id}
          type="button"
          aria-pressed={activeGroupId === group.id}
          onClick={() => updateActiveGroup(group.id)}
          className={activeGroupId === group.id ? "sitemap-v4-chip is-active min-h-11" : "sitemap-v4-chip min-h-11"}
        >
          {siteNavigationText(group.label, locale)}
        </button>
      ))}
    </div>

    <section
      aria-label={bt("목적별 기능 목록", "Features by purpose")}
      data-testid="sitemap-zero-click-directory"
      key={activeGroupId}
      className="sitemap-v4-grid ink-cascade"
    >
      {filteredGroups.length > 0 ? (
        filteredGroups.map(({ group, cards }) => {
          return (
            <article key={group.id} className="sitemap-v4-domain-card ink-frame">
              <div className="sitemap-v4-domain-head">
                <div className="sitemap-v4-domain-title">
                  <SitePurposeGraphic group={group} />
                  <div>
                    <h2>{siteNavigationText(group.label, locale)}</h2>
                    <p>{siteNavigationText(group.description, locale)}</p>
                  </div>
                </div>
                <span className="sitemap-v4-domain-count">{`${cards.length}${locale === "en" ? "" : "개"}`}</span>
              </div>
              <ul className="sitemap-v4-link-list">
                {cards.map((card) => (
                  <li key={`${group.id}-${card.id}`}>
                    <Link href={card.href} className="sitemap-v4-direct-link">
                      <span>
                        <strong>{card.title}</strong>
                        <small>{card.desc}</small>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </article>
          );
        })
      ) : (
        <div className="sitemap-v4-empty">
          <p>{bt("일치하는 기능이 없어요. 검색어를 지우거나 전체 기능 목록에서 찾아보세요.", "No features match. Clear the query or look in the full feature list.")}</p>
          <span className="flex flex-wrap gap-2">
            <button
              type="button"
              className="sitemap-v4-chip min-h-11"
              onClick={resetHubFilters}
            >
              {bt("필터 초기화", "Reset filter")}
            </button>
            <Link href="/sitemap/all" className="sitemap-v4-chip min-h-11">{bt("전체 기능 목록", "Full feature list")}</Link>
          </span>
        </div>
      )}
    </section>

    <nav className="sitemap-menu-sections" aria-label={bt("목적별 메뉴", "Menus by purpose")}>
      {SITE_NAVIGATION_GROUPS.map((group) => {
        return <Link key={group.id} href={`/sitemap/${group.id}`} className="sitemap-menu-section">
          <SitePurposeGraphic group={group} />
          <span><strong>{siteNavigationText(group.label, locale)}</strong><small>{siteNavigationText(group.description, locale)}</small></span>
          <ChevronRight size={19} aria-hidden="true" />
        </Link>;
      })}
    </nav>

    <nav className="sitemap-menu-utilities" aria-label={bt("계정과 도움말", "Account and help")}>
      {SITE_UTILITY_NAVIGATION.map((item) => <Link key={item.id} href={item.href}>{siteNavigationText(item.label, locale)}</Link>)}
    </nav>
    <Link href="/sitemap/all" className="sitemap-menu-directory">
      <span>{bt("전체 기능 목록 보기", "Browse every feature")}</span><ArrowRight size={17} aria-hidden="true" />
    </Link>
  </div>;
}

export function SitemapSectionPage() {
  const { section } = useParams<{ section: string }>();
  const bt = useBilingual("SitemapPage");
  const locale = useI18n((state) => state.lang);
  const group = SITE_NAVIGATION_GROUPS.find((item) => item.id === section?.toLowerCase());

  return <div className="sitemap-menu-page" data-sitemap-view="section">
    <Link href="/sitemap" className="sitemap-menu-back"><ArrowLeft size={18} aria-hidden="true" />{bt("전체 메뉴", "All menus")}</Link>
    <header className="sitemap-menu-header">
      <h1>{group ? siteNavigationText(group.label, locale) : bt("메뉴를 찾을 수 없어요", "Menu not found")}</h1>
      <p>{group ? siteNavigationText(group.description, locale) : bt("전체 메뉴에서 하려는 일을 다시 골라주세요.", "Return to all menus and choose what you want to do.")}</p>
    </header>
    {group ? <nav className="sitemap-menu-destinations" aria-label={siteNavigationText(group.label, locale)}>
      {group.items.map((item) => <MenuDestination key={item.id} item={item} />)}
    </nav> : null}
  </div>;
}
