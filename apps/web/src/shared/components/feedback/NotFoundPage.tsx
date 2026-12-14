import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowLeft, ArrowRight, BookOpen, Compass, FolderOpen, MessageSquare, Search, Store } from "lucide-react";
import type { FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { MissingPanelArt } from "@/shared/components/feedback/missing-panel/MissingPanelArt";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("NotFoundPage", ko, en);

const QUICK_RETURN_AXES = [
  { href: "/studio", ko: "내 작업", en: "My work", icon: FolderOpen },
  { href: "/market", ko: "소재 마켓", en: "Asset Market", icon: Store },
  { href: "/discover", ko: "작품 찾기", en: "Discover", icon: Compass },
  { href: "/community", ko: "커뮤니티", en: "Community", icon: MessageSquare },
  { href: "/learn", ko: "배우기", en: "Learn", icon: BookOpen },
] as const;

/**
 * 404 화면. 잘못된 요청 경로를 바로 알려 주고 이전 화면 복귀·핵심 5축 이동·작품 검색으로 이탈을 막는다.
 * 숫자 404는 그림(빠진 컷 + 효과음)이 말하고, 글은 원인 한 줄과 복귀 동선만 둔다.
 */
export function NotFoundPage() {
  useBilingualI18nRevision();
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const requestedPath = pathname || "/";

  // 네이티브 GET 제출은 전체 문서를 새로고침해 SPA 상태를 버린다 — 라우터로 이동한다.
  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get("q");
    if (typeof query !== "string" || !query.trim()) return;
    navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <Container size="app" className="py-8 sm:py-12 lg:py-10 [word-break:keep-all]">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:gap-12">
        <section className="w-full min-w-0 lg:order-2 [word-break:keep-all]" aria-labelledby="not-found-title">
          <h1 id="not-found-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{t("page.notFound.title")}</h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-fg-2">
            {bi("주소가 바뀌었거나 없어진 페이지예요.", "This page has moved or no longer exists.")}
          </p>
          <p className="mt-2 max-w-md text-xs leading-6 text-fg-3">
            {bi("요청한 경로:", "Requested path:")}{" "}
            <code data-testid="not-found-path" className="rounded bg-raised px-1.5 py-0.5 font-mono text-fg [overflow-wrap:anywhere] [word-break:normal]">
              {requestedPath}
            </code>
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2 [word-break:keep-all]" })}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {bi("이전 화면으로", "Go back")}
            </button>
            <Link href="/" className={buttonClass({ className: "min-h-11 gap-2 [word-break:keep-all]" })}>
              {t("page.notFound.home")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <nav aria-label={bi("주요 화면 바로가기", "Quick return links")} className="mt-5 max-w-md">
            <p className="mb-2 text-xs font-medium text-fg-2">{bi("주요 화면으로 바로 이동", "Jump to core sections")}</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_RETURN_AXES.map(({ href, ko, en, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className={buttonClass({ variant: "quiet", className: "min-h-11 gap-1.5 px-3 text-xs [word-break:keep-all]" })}
                >
                  <Icon size={15} aria-hidden="true" />
                  {bi(ko, en)}
                </Link>
              ))}
            </div>
          </nav>
          <form onSubmit={handleSearch} role="search" aria-label={bi("작품 검색", "Search stories")} className="mt-6 max-w-md">
            <label htmlFor="not-found-search" className="mb-2 block text-xs font-medium text-fg-2">{bi("작품 검색", "Search stories")}</label>
            <div className="flex gap-2">
              <input id="not-found-search" name="q" type="search" required maxLength={120} placeholder={bi("작품 제목이나 작가 이름", "Story title or author")} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm" />
              <button type="submit" className={buttonClass({ variant: "quiet", className: "min-h-11 shrink-0 gap-2 [word-break:keep-all]" })}><Search size={16} aria-hidden="true" />{bi("검색", "Search")}</button>
            </div>
          </form>
        </section>
        <div className="-mx-1 pt-[7%] sm:mx-0 lg:order-1 lg:pt-[5%]">
          <MissingPanelArt />
        </div>
      </div>
    </Container>
  );
}
