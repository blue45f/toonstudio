import {
  Accessibility,
  ArrowUpRight,
  BookOpenCheck,
  Brush,
  Check,
  ChevronDown,
  Clipboard,
  Copyright,
  Download,
  HardDriveDownload,
  KeyRound,
  LifeBuoy,
  Link2,
  MessageCircleQuestion,
  PackageCheck,
  Search,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import "./legal-scene.css";
import "./support-center.css";

import { SiteShowMoreButton } from "./public/site-rail";
import { useMobileShowMore } from "./public/site-show-more";
import { CustomerSupportChat } from "./CustomerSupportChat";
import {
  buildSupportPathsCsv,
  downloadSupportPathsCsv,
  parseSupportQueryParam,
} from "./support-page-csv";

import Link from "@/shared/navigation/router-link";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/container";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { MotionEmptyState } from "@/shared/motion-assets/motion-assets-empty";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("SupportPage", ko, en);

const SUPPORT_PATHS = [
  {
    id: "recovery",
    icon: HardDriveDownload,
    ko: {
      title: "저장, 동기화, 복구",
      description: "저장 상태, 다른 탭 동기화, 버전 복구와 임시 작업을 확인해요.",
      keywords: "저장 동기화 복구 임시 작업 버전 사라짐 autosave sync",
      links: [["버전·복구 열기", "/studio/versions"], ["Studio 도움말", "/studio/manual"]],
    },
    en: {
      title: "Save, sync & recovery",
      description: "Check save state, cross-tab sync, version recovery and temporary work.",
      keywords: "save sync recovery temporary version lost autosave",
      links: [["Open versions & recovery", "/studio/versions"], ["Studio manual", "/studio/manual"]],
    },
  },
  {
    id: "account",
    icon: KeyRound,
    ko: {
      title: "계정, 로그인, 데이터",
      description: "로그인, 프로필, 데이터 보관과 계정 설정을 확인해요.",
      keywords: "계정 로그인 프로필 데이터 탈퇴 비밀번호 account login",
      links: [["내 정보", "/me"], ["설정", "/settings"]],
    },
    en: {
      title: "Account, login & data",
      description: "Check login, profile, data retention and account settings.",
      keywords: "account login profile data withdrawal password",
      links: [["My info", "/me"], ["Settings", "/settings"]],
    },
  },
  {
    id: "drawing",
    icon: Brush,
    ko: {
      title: "드로잉, 브러시, 편집기",
      description: "캔버스, 브러시, 레이어, 단축키와 작업공간 문제를 해결해요.",
      keywords: "그림 드로잉 브러시 캔버스 레이어 편집기 단축키 drawing brush canvas",
      links: [["Studio 사용 설명서", "/studio/manual"], ["브러시 작업공간", "/studio/brushes"]],
    },
    en: {
      title: "Drawing, brushes & editor",
      description: "Fix canvas, brush, layer, shortcut and workspace issues.",
      keywords: "drawing brush canvas layer editor shortcuts",
      links: [["Studio manual", "/studio/manual"], ["Brush workspace", "/studio/brushes"]],
    },
  },
  {
    id: "assets",
    icon: PackageCheck,
    ko: {
      title: "마켓, 소재, 호환성",
      description: "설치한 소재, 업데이트, 파일 형식과 프로젝트 호환성을 확인해요.",
      keywords: "마켓 에셋 소재 설치 다운로드 업데이트 호환성 market asset install",
      links: [["내 소재", "/market/library"], ["핏 랩", "/market/fit"]],
    },
    en: {
      title: "Market, assets & compatibility",
      description: "Check installed materials, updates, file formats and project compatibility.",
      keywords: "market asset material install download update compatibility",
      links: [["My assets", "/market/library"], ["Asset fit lab", "/market/fit"]],
    },
  },
  {
    id: "accessibility",
    icon: Accessibility,
    ko: {
      title: "접근성, 키보드, 표시",
      description: "키보드 조작, 화면 표시, 모션과 보조 기술 지원을 확인해요.",
      keywords: "접근성 키보드 스크린리더 대비 모션 accessibility keyboard",
      links: [["접근성 안내", "/accessibility"], ["디자인 시스템", "/design"]],
    },
    en: {
      title: "Accessibility, keyboard & display",
      description: "Check keyboard operation, screen display, motion and assistive tech support.",
      keywords: "accessibility keyboard screen reader contrast motion",
      links: [["Accessibility guide", "/accessibility"], ["Design system", "/design"]],
    },
  },
  {
    id: "rights",
    icon: Copyright,
    ko: {
      title: "저작권, 개인정보, 권리",
      description: "콘텐츠 권리, 신고 절차와 개인정보 처리 기준을 확인해요.",
      keywords: "저작권 권리 개인정보 신고 삭제 privacy copyright",
      links: [["저작권 안내", "/copyright"], ["개인정보처리방침", "/privacy"]],
    },
    en: {
      title: "Copyright, privacy & rights",
      description: "Check content rights, reporting procedures and privacy handling standards.",
      keywords: "copyright rights privacy report delete",
      links: [["Copyright notice", "/copyright"], ["Privacy policy", "/privacy"]],
    },
  },
] as const;

const MOBILE_PATH_LIMIT = 3;
const COPIED_RESET_MS = 2_500;

function normalized(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/\s+/gu, " ").trim();
}

function supportDiagnostic(): string {
  if (typeof window === "undefined") return "";
  const pathname = window.location.pathname;
  const values = [
    bi("ToonStudio 지원 진단", "ToonStudio support diagnostic"),
    `${bi("경로", "Path")}: ${pathname}`,
    `${bi("온라인", "Online")}: ${navigator.onLine ? bi("예", "Yes") : bi("아니요", "No")}`,
    `${bi("언어", "Language")}: ${navigator.language || bi("알 수 없음", "Unknown")}`,
    `${bi("화면", "Screen")}: ${window.innerWidth}×${window.innerHeight}`,
    `${bi("격리 실행", "Isolated execution")}: ${globalThis.crossOriginIsolated === true ? bi("예", "Yes") : bi("아니요", "No")}`,
    `${bi("시각", "Time")}: ${new Date().toISOString()}`,
  ];
  return values.join("\n");
}

export function SupportPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  useDocumentTitle(bi("이용 문의 · 문제 해결과 지원 경로", "Support · troubleshooting and help paths"));

  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseSupportQueryParam(searchParams.get("q")));
  const [copied, setCopied] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  const updateQuery = (nextValue: string) => {
    const cleaned = nextValue.slice(0, 120);
    setQuery(cleaned);
    const next = new URLSearchParams(searchParams);
    if (cleaned.trim()) next.set("q", cleaned.trim());
    else next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const matches = useMemo(() => {
    const terms = normalized(query).split(" ").filter(Boolean);
    if (!terms.length) return SUPPORT_PATHS;
    return SUPPORT_PATHS.filter((item) => {
      const ko = item.ko;
      const en = item.en;
      const text = normalized(`${ko.title} ${ko.description} ${ko.keywords} ${en.title} ${en.description} ${en.keywords}`);
      return terms.every((term) => text.includes(term));
    });
  }, [query]);
  const mobilePaths = useMobileShowMore(matches.length, MOBILE_PATH_LIMIT, query);

  const copyDiagnostic = async () => {
    try {
      await navigator.clipboard.writeText(supportDiagnostic());
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_RESET_MS);
    } catch {
      setCopied(false);
    }
  };

  const copySupportShareLink = async () => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedShareLink(true);
      }
    } catch {
      setCopiedShareLink(false);
    }
  };

  const exportPathsCsv = () => {
    const rows = matches.map((item) => {
      const c = locale === "en" ? item.en : item.ko;
      return {
        id: item.id,
        title: c.title,
        description: c.description,
        links: c.links.map(([, href]) => href).join(" | "),
      };
    });
    downloadSupportPathsCsv(
      `toonstudio-support-paths-${locale}.csv`,
      buildSupportPathsCsv(rows, locale),
    );
  };

  const more: MoreItem[] = [
    { id: "chat", label: bi("AI 고객센터 · 1:1 문의", "AI help center · Private chat"), href: "#support-chat", icon: LifeBuoy },
    { id: "question", label: bi("공개 이용 질문", "Public usage questions"), to: "/feedback?type=question", icon: MessageCircleQuestion },
    { id: "bug", label: bi("버그 제보", "Report a bug"), to: "/feedback?type=bug", icon: Wrench },
    { id: "copy", label: copiedShareLink ? bi("주소 복사됨", "Link copied") : bi("주소 복사", "Copy link"), icon: copiedShareLink ? Check : Link2, onSelect: () => void copySupportShareLink() },
    { id: "csv", label: bi("도움말 CSV", "Help topics CSV"), icon: Download, onSelect: exportPathsCsv },
  ];

  return (
    <Container size="wide" className="support-center py-4 [word-break:keep-all] sm:py-6">
      <SceneHead
        scene="ring"
        size="hero"
        title={bi("도움", "Help")}
        titleId="support-title"
        action={{ label: bi("찾기", "Find"), href: "#support-finder-title", icon: Search }}
        more={more}
        moreLabel={bi("더보기", "More")}
      >
        <label className="support-center__search">
          <span className="sr-only">{bi("지원 항목 검색", "Search support topics")}</span>
          <Search size={19} aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => updateQuery(event.target.value)} placeholder={bi("저장 복구, 로그인, 브러시", "save recovery, login")} />
        </label>
      </SceneHead>

      <CustomerSupportChat />

      <section className="support-center__finder" aria-labelledby="support-finder-title">
        <h2 id="support-finder-title" className="sr-only">{bi("어떤 문제를 해결하고 있나요?", "What problem are you solving?")}</h2>
        <p className={query.trim() ? "support-center__result-count tabular-nums" : "sr-only"} role="status">{bi(`도움말 ${matches.length}개`, `${matches.length} help topics`)}</p>
        {matches.length ? (
          <>
            <div className="support-center__path-grid">
              {matches.map((item, index) => {
                const copy = bi(item.ko, item.en);
                return (
                  <article key={item.id} title={copy.description} data-mobile-hidden={mobilePaths.hiddenOnMobile(index) || undefined}>
                    <span className="support-center__path-icon"><item.icon size={21} aria-hidden="true" /></span>
                    <h3>{copy.title}</h3>
                    <div>{copy.links.map(([label, href]) => <Link key={href} href={href} className="min-h-11 [word-break:keep-all]">{label}<ArrowUpRight size={14} aria-hidden="true" /></Link>)}</div>
                  </article>
                );
              })}
            </div>
            <SiteShowMoreButton
              className="sm:hidden"
              remaining={mobilePaths.remaining}
              onClick={mobilePaths.expand}
              label={bi(`도움말 ${mobilePaths.remaining}개 더 보기`, `Show ${mobilePaths.remaining} more topics`)}
            />
          </>
        ) : (
          <MotionEmptyState
            kind="search"
            title={bi("일치하는 도움말을 찾지 못했어요.", "No matching help topic found.")}
            description={bi("검색어를 줄이거나 공개 이용 질문으로 상황을 알려주세요. 개인정보와 미공개 작품은 게시하지 마세요.", "Shorten your search or tell us what happened through public questions. Don't post personal data or unpublished works.")}
            action={
              <button
                type="button"
                onClick={() => updateQuery("")}
                className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised"
              >
                {bi("검색 초기화", "Reset search")}
              </button>
            }
          />
        )}
      </section>

      <div className="support-center__lower-grid">
        <section
          className="support-center__diagnostic rounded-lg border border-line bg-panel p-4 [word-break:keep-all]"
          aria-labelledby="support-diagnostic-title"
        >
          <h2 id="support-diagnostic-title" className="m-0 text-base font-bold text-fg">
            {bi("진단 복사", "Diagnostics")}
          </h2>
          <p className="mt-1 mb-0 text-sm text-fg-2">
            {bi("문제 확인에 필요한 정보만 복사해요.", "Copy only what's needed to check the problem.")}
          </p>
          <details className="support-center__preview">
            <summary className="min-h-11 [word-break:keep-all]">{bi("복사될 내용 미리 보기", "Preview what will be copied")}<ChevronDown size={16} aria-hidden="true" /></summary>
            <pre aria-label={bi("복사될 진단 정보", "Diagnostic info to be copied")}>{supportDiagnostic()}</pre>
          </details>
          <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => { void copyDiagnostic(); }}>
            {copied ? <Check size={17} aria-hidden="true" /> : <Clipboard size={17} aria-hidden="true" />}
            {copied ? bi("복사했어요", "Copied") : bi("진단 정보 복사", "Copy diagnostic info")}
          </button>
        </section>

        <details className="legal-fold">
        <summary className="min-h-11 [word-break:keep-all]">{bi("문의 창구", "Channels")}</summary>
        <section className="support-center__channels" aria-labelledby="support-channel-title">
          <h2 id="support-channel-title" className="sr-only">{bi("문의 성격에 맞는 공간", "A place matched to your inquiry")}</h2>
          <ul>
            <li><BookOpenCheck size={19} aria-hidden="true" /><div><strong>{bi("사용법과 일반 질문", "How-to & general questions")}</strong><span>{bi("도움말을 먼저 확인하고 해결되지 않으면 공개 이용 질문을 남겨요.", "Check the help center first; if that doesn't solve it, leave a public question.")}</span><Link href="/help" className="min-h-11 [word-break:keep-all]">{bi("도움말 보기", "View help")}<ArrowUpRight size={14} aria-hidden="true" /></Link></div></li>
            <li><Wrench size={19} aria-hidden="true" /><div><strong>{bi("버그, 아이디어, 기능 요청", "Bugs, ideas & feature requests")}</strong><span>{bi("중복을 검색하고 다른 사용자의 경험과 운영 상태를 함께 확인해요.", "Search for duplicates and compare with other users' experiences and service status.")}</span><Link href="/feedback" className="min-h-11 [word-break:keep-all]">{bi("제보·제안 보드", "Feedback board")}<ArrowUpRight size={14} aria-hidden="true" /></Link></div></li>
            <li><ShieldAlert size={19} aria-hidden="true" /><div><strong>{bi("계정·결제 관련 비공개 문의", "Private account & payment inquiries")}</strong><span>{bi("비공개 1:1 채팅에서 운영자에게 문의하세요. 비밀번호나 API 키, 결제 인증 정보는 입력하지 마세요.", "Contact an operator through private chat. Do not enter passwords, API keys or payment credentials.")}</span><Link href="#support-chat" className="min-h-11 [word-break:keep-all]">{bi("1:1 문의 열기", "Open private support chat")}<ArrowUpRight size={14} aria-hidden="true" /></Link></div></li>
          </ul>
        </section>
        </details>
      </div>
    </Container>
  );
}
