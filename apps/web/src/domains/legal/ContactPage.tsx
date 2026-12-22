import {
  Activity,
  Bug,
  Check,
  Database,
  Download,
  HandCoins,
  Handshake,
  Link2,
  LifeBuoy,
  MailCheck,
  MessagesSquare,
  Palette,
  PenLine,
  Search,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildContactPathsCsv,
  downloadContactPathsCsv,
  parseContactQueryParam,
} from "./contact-paths-csv";

import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./legal-scene.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ContactPage", ko, en);

/** 타일에 보이는 짧은 이름과 장면. 긴 설명은 화면 읽기용 description 으로만 간다. */
const TILE_LOOK: Record<string, { readonly scene: SceneId; readonly ko: string; readonly en: string }> = {
  general: { scene: "desk", ko: "이용 문의", en: "Support" },
  business: { scene: "crew", ko: "사업 제휴", en: "Business" },
  "support-us": { scene: "gallery", ko: "응원하기", en: "Support us" },
  bug: { scene: "lost", ko: "버그 제보", en: "Bug" },
};

const SUPPORT_LINKS = [
  {
    id: "general",
    icon: MessagesSquare,
    href: "/support",
    ko: ["사이트 문의", "서비스 이용, 계정, 데이터 표시처럼 일반 문의를 남겨요."],
    en: ["General support", "General questions about using the service, accounts and data display."],
  },
  {
    id: "business",
    icon: Handshake,
    href: "/business",
    ko: ["투자, 제휴, 후원 문의", "투자·IR, 콘텐츠/IP, 광고·스폰서십 제안을 비공개로 접수해요."],
    en: ["Investment & partnership", "Private intake for investment/IR, content/IP and ads/sponsorship proposals."],
  },
  {
    id: "support-us",
    icon: HandCoins,
    href: "/support-us",
    ko: ["ToonStudio 응원하기", "개인 서포터 결제 준비 상태, 기업 스폰서십, 공익 기부의 서로 다른 경로를 확인해요."],
    en: ["Support ToonStudio", "Compare individual supporter readiness, corporate sponsorship and public-benefit donations."],
  },
  {
    id: "bug",
    icon: Bug,
    href: "/feedback?type=bug",
    ko: ["버그 제보", "오류 화면, 재현 경로, 기대 동작을 자사 제보 보드에 남겨요."],
    en: ["Report a bug", "File the error screen, reproduction path and expected behavior on our feedback board."],
  },
] as const;

const TYPES = [
  {
    id: "tools-education",
    icon: Palette,
    ko: ["창작 도구·교육", "웹툰 드로잉 수업, 창작 워크숍, 제작 도구를 활용하는 협업 제안."],
    en: ["Creation tools & education", "Proposals for webtoon drawing classes, creation workshops and production tools."],
  },
  {
    id: "partnership",
    icon: Handshake,
    ko: ["업무 제휴", "플랫폼 연동, 콘텐츠 제휴, 공동 기획·프로모션 등 비즈니스 제안."],
    en: ["Business partnership", "Business proposals: platform integration, content partnerships and co-planned promotions."],
  },
  {
    id: "resources-data",
    icon: Database,
    ko: ["리소스·데이터", "드로잉 리소스 공유, 카탈로그 정보 활용, 출처와 사용 조건에 관한 문의."],
    en: ["Resources & data", "Questions about drawing resource sharing, catalog data use, sources and usage terms."],
  },
  {
    id: "etc",
    icon: MessagesSquare,
    ko: ["기타 문의", "서비스 투자·IR, 후원·스폰서십, 채용, 권리 관련 등 그 밖의 문의."],
    en: ["Everything else", "Other questions about investment/IR, sponsorships, hiring and rights."],
  },
] as const;

export function ContactPage() {
  useBilingualI18nRevision();
  const lang = useI18n((state) => state.lang);
  const locale: "ko" | "en" = lang === "en" ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => parseContactQueryParam(searchParams.get("q")));
  const [copiedLink, setCopiedLink] = useState(false);

  useDocumentTitle(bi("문의·제휴 · 함께 만드는 웹툰 창작 환경", "Contact & partnerships · building a better webtoon environment together"));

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
  const visibleSupportLinks = normalizedQuery
    ? SUPPORT_LINKS.filter((link) => `${link.ko.join(" ")} ${link.en.join(" ")} ${link.href}`.toLowerCase().includes(normalizedQuery))
    : SUPPORT_LINKS;
  const visibleTypes = normalizedQuery
    ? TYPES.filter((type) => `${type.ko.join(" ")} ${type.en.join(" ")}`.toLowerCase().includes(normalizedQuery))
    : TYPES;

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
    const supportRows = visibleSupportLinks.map((link) => {
      const [title, body] = locale === "en" ? link.en : link.ko;
      return { id: link.id, href: link.href, title, body };
    });
    const topicRows = visibleTypes.map((type) => {
      const [title, body] = locale === "en" ? type.en : type.ko;
      return { id: type.id, title, body };
    });
    downloadContactPathsCsv(
      `toonstudio-contact-paths-${locale}.csv`,
      buildContactPathsCsv(supportRows, topicRows, locale),
    );
  };

  const more: MoreItem[] = [
    { label: bi("사업 문의", "Business inquiries"), to: "/business", icon: Handshake },
    { label: bi("도움말", "Help"), to: "/help", icon: LifeBuoy },
    { label: copiedLink ? bi("주소 복사됨", "Link copied") : bi("문의 안내 주소 복사", "Copy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyLink() },
    { label: bi("문의 경로 CSV", "Export paths CSV"), icon: Download, onSelect: handleExportCsv },
  ];

  return (
    <div className="legal-scene">
      <SceneHead
        scene="post"
        size="strip"
        title={bi("문의", "Contact")}
        titleId="contact-title"
        action={{ label: bi("문의 쓰기", "Write"), to: "/support", icon: PenLine }}
        more={more}
        moreLabel={bi("더보기", "More")}
      >
        <label className="legal-scene__search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            data-testid="contact-path-search"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={bi("버그, 제휴, 교육", "Bug, partner")}
            aria-label={bi("문의 경로 및 주제 검색", "Filter contact paths and topics")}
          />
        </label>
      </SceneHead>

      <PictureGrid label={bi("문의 경로", "Contact paths")} flow="grid" min="9rem">
        {visibleSupportLinks.map((link) => {
          const look = TILE_LOOK[link.id];
          const [title, body] = bi(link.ko, link.en);
          return (
            <PictureTile
              key={link.id}
              to={link.href}
              scene={look?.scene ?? "post"}
              label={look ? bi(look.ko, look.en) : title}
              description={`${title}. ${body}`}
            />
          );
        })}
      </PictureGrid>

      <div className="legal-scene__folds">
        <details className="legal-fold">
          <summary>{bi("받는 주제", "Topics")}<span className="legal-fold__count">{visibleTypes.length}</span></summary>
          <ul>
            {visibleTypes.map((type) => {
              const [title, body] = bi(type.ko, type.en);
              return (
                <li key={type.id}>
                  <type.icon size={18} aria-hidden="true" />
                  <span>
                    <strong>{title}</strong>
                    <small>{body}</small>
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
        <details className="legal-fold">
          <summary>{bi("보낸 뒤", "After")}</summary>
          <ul>
            <li>
              <MessagesSquare size={18} aria-hidden="true" />
              <span>{bi("제안·버그는 보드에서 운영자 답변과 처리 상태를 확인해요.", "Ideas and bugs: see operator replies and status on the board.")}</span>
            </li>
            <li>
              <MailCheck size={18} aria-hidden="true" />
              <span>{bi("사업 문의는 비공개로 검토한 뒤 입력한 이메일로 회신드려요.", "Business: reviewed privately, then answered at the email you entered.")}</span>
            </li>
            <li>
              <Activity size={18} aria-hidden="true" />
              <span>
                {bi("장애 같다면 먼저 ", "If it looks like an outage, check the ")}
                <Link href="/status">{bi("상태 페이지", "status page")}</Link>
              </span>
            </li>
          </ul>
        </details>
      </div>
    </div>
  );
}
