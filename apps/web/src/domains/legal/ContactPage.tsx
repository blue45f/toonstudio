import {
  Activity,
  Bug,
  Check,
  Database,
  Download,
  HandCoins,
  Handshake,
  Link2,
  Mail,
  MailCheck,
  MessagesSquare,
  Palette,
  Search,
} from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  buildContactPathsCsv,
  downloadContactPathsCsv,
  parseContactQueryParam,
} from "./contact-paths-csv";
import { SiteLinkCard } from "./public/site-link-card";
import { SitePageArt } from "./public/site-page-art";
import { SitePageHeader } from "./public/site-page-header";

import { Container, Section } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("ContactPage", ko, en);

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

  return (
    <Container size="wide" className="py-7 sm:py-10 lg:py-12">
      <SitePageHeader
        size="hero"
        icon={Mail}
        eyebrow={bi("문의 · 함께 만드는 웹툰 환경", "CONTACT · CREATE SOMETHING TOGETHER")}
        title={bi("웹툰을 만드는 더 나은 환경, 함께.", "A better environment for making webtoons, together.")}
        description={bi(
          "문의 성격에 맞는 경로를 고르면 가장 빠르게 답을 받을 수 있어요. 이용 문제는 지원 센터에서, 투자와 제휴, 스폰서십은 비공개 비즈니스 센터에서 받아요.",
          "Pick the path that matches your question for the fastest answer. Usage problems go to support; investment, partnership and sponsorship go to the private business center.",
        )}
        aside={<SitePageArt kind="collaborate" caption={bi("문의·협업 지원 아틀리에 일러스트", "Contact and support atelier illustration")} />}
        asideClassName="hidden lg:block"
        actions={
          <>
            <Link href="/business" className={buttonClass({ size: "md", className: "min-h-11 gap-2" })}>
              <Handshake size={16} aria-hidden="true" />
              {bi("비즈니스 문의", "Business inquiries")}
            </Link>
            <Link href="/help" className={buttonClass({ variant: "ghost", size: "md", className: "min-h-11" })}>
              {bi("사용법과 도움말", "How-to & help")}
            </Link>
          </>
        }
      />

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-card/70 px-3.5 py-2.5">
        <label className="relative flex min-w-[220px] flex-1 items-center">
          <Search size={15} className="pointer-events-none absolute left-3 text-fg-3" aria-hidden="true" />
          <input
            type="search"
            data-testid="contact-path-search"
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder={bi("문의 경로·주제 검색 (버그, 제휴, 교육…)", "Filter contact paths & topics")}
            aria-label={bi("문의 경로 및 주제 검색", "Filter contact paths and topics")}
            enterKeyHint="search"
            autoComplete="off"
            className="min-h-11 w-full rounded-xl border border-line bg-panel pl-9 pr-3 text-base sm:text-sm text-fg outline-none transition-colors focus:border-accent"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="contact-copy-link"
            onClick={() => void handleCopyLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
            {copiedLink ? bi("주소 복사됨", "Link copied") : bi("문의 안내 주소 복사", "Copy link")}
          </button>
          <button
            type="button"
            data-testid="contact-export-csv"
            onClick={handleExportCsv}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-accent hover:text-fg"
          >
            <Download size={14} aria-hidden="true" />
            {bi("문의 경로 CSV", "Export paths CSV")}
          </button>
        </div>
      </div>

      <section aria-labelledby="contact-after-title" className="mt-8 rounded-2xl border border-line/80 bg-panel/45 p-5 sm:mt-10 sm:p-6">
        <p className="text-xs font-bold tracking-[0.025em] text-accent">{bi("문의 접수 후 진행 안내", "AFTER YOU SEND")}</p>
        <h2 id="contact-after-title" className="mt-2 font-display text-lg font-bold text-fg">
          {bi("보낸 뒤에는 이렇게 진행돼요", "What happens after you send")}
        </h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          <li className="flex gap-3">
            <MessagesSquare className="mt-0.5 shrink-0 text-accent" size={18} aria-hidden="true" />
            <span className="min-w-0">
              <strong className="block text-sm font-bold text-fg">{bi("피드백 보드", "Feedback board")}</strong>
              <span className="mt-1 block text-xs leading-5 text-fg-2">{bi("제안·버그 제보에는 운영자 답변과 처리 상태가 붙어요. 남긴 보드에서 이어서 확인할 수 있어요.", "Suggestions and bug reports get an operator reply and a progress status, right on the board where you posted.")}</span>
            </span>
          </li>
          <li className="flex gap-3">
            <MailCheck className="mt-0.5 shrink-0 text-accent" size={18} aria-hidden="true" />
            <span className="min-w-0">
              <strong className="block text-sm font-bold text-fg">{bi("비즈니스 문의", "Business inquiries")}</strong>
              <span className="mt-1 block text-xs leading-5 text-fg-2">{bi("비공개로 접수해 검토한 뒤, 입력한 이메일로 회신드려요.", "Received privately, reviewed, then answered at the email you entered.")}</span>
            </span>
          </li>
          <li className="flex gap-3">
            <Activity className="mt-0.5 shrink-0 text-accent" size={18} aria-hidden="true" />
            <span className="min-w-0">
              <strong className="block text-sm font-bold text-fg">{bi("서비스 장애 같다면", "If it looks like an outage")}</strong>
              <span className="mt-1 block text-xs leading-5 text-fg-2">
                {bi("문의 전에 ", "Before writing in, check the ")}
                <Link href="/status" className="font-semibold text-accent hover:underline">{bi("상태 페이지", "status page")}</Link>
                {bi("에서 알려진 문제인지 먼저 확인해 보세요.", " to see whether it is already a known issue.")}
              </span>
            </span>
          </li>
        </ul>
      </section>

      <Section
        className="mt-10 sm:mt-12"
        eyebrow={bi("문의 경로 선택", "CHOOSE A PATH")}
        title={bi("문의 성격에 맞는 전용 경로", "Dedicated paths matched to your inquiry")}
        desc={bi("공개해도 되는 제안과 오류는 제보 보드, 연락처가 담기는 사업 문의는 비공개 센터를 이용해 주세요.", "Use the feedback board for public-safe ideas and bugs, and the private center for business inquiries with contact details.")}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {visibleSupportLinks.map((link) => {
            const [title, body] = bi(link.ko, link.en);
            return <SiteLinkCard key={link.id} href={link.href} icon={link.icon} title={title} description={body} cta={bi("열기", "Open")} />;
          })}
        </div>
      </Section>

      <Section
        className="mt-12 sm:mt-14"
        eyebrow={bi("환영하는 협업 주제", "WHAT WE WELCOME")}
        title={bi("이런 문의를 받아요", "We welcome these kinds of inquiries")}
        desc={bi("아래 주제라면 비즈니스 센터에서 비공개로 제안해 주세요.", "For these topics, send a private proposal through the business center.")}
      >
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {visibleTypes.map((type) => {
            const [title, body] = bi(type.ko, type.en);
            return (
              <li key={type.id} className="flex gap-3 rounded-2xl border border-line/80 bg-panel/45 p-4">
                <type.icon className="mt-0.5 shrink-0 text-accent" size={18} aria-hidden="true" />
                <span className="min-w-0">
                  <strong className="block break-keep text-sm font-bold text-fg">{title}</strong>
                  <span className="mt-1 block break-keep text-xs leading-5 text-fg-2">{body}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Section>
    </Container>
  );
}
