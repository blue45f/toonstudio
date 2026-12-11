import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, FolderOpen, Search } from "lucide-react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { MissingPanelArt } from "@/shared/components/feedback/missing-panel/MissingPanelArt";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("NotFoundPage", ko, en);

/**
 * 404 화면. 길을 잃은 사람에게는 "무엇이 없는지 한 줄 + 갈 곳"이 필요하다 — 갈 곳은 홈, 내 작업, 작품 검색 셋.
 * 숫자 404 는 그림(빠진 컷 + 효과음)이 말하고, 글은 원인 한 줄만 둔다. 데스크톱은 그림이 왼쪽, 글이 오른쪽이라
 * 떨어진 조각은 주 단추에서 먼 쪽(왼쪽 아래)에 있다. 휴대폰은 글 → 그림 순서라 조각이 단추 반대쪽(아래)으로 떨어진다.
 */
export function NotFoundPage() {
  useBilingualI18nRevision();
  const t = useT();
  const navigate = useNavigate();

  // 네이티브 GET 제출은 전체 문서를 새로고침해 SPA 상태를 버린다 — 라우터로 이동한다.
  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get("q");
    if (typeof query !== "string" || !query.trim()) return;
    navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  };

  return (
    <Container size="app" className="py-8 sm:py-12 lg:py-10">
      <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:gap-12">
        <section className="w-full lg:order-2" aria-labelledby="not-found-title">
          <h1 id="not-found-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{t("page.notFound.title")}</h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-fg-2">
            {bi("주소가 바뀌었거나 없어진 페이지예요.", "This page has moved or no longer exists.")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className={buttonClass({ className: "min-h-11 gap-2" })}>
              {t("page.notFound.home")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href="/studio" className={buttonClass({ variant: "quiet", className: "min-h-11 gap-2" })}>
              <FolderOpen size={16} aria-hidden="true" />
              {bi("내 작업", "My work")}
            </Link>
          </div>
          <form onSubmit={handleSearch} role="search" aria-label={bi("작품 검색", "Search stories")} className="mt-6 max-w-md">
            <label htmlFor="not-found-search" className="mb-2 block text-xs font-medium text-fg-2">{bi("작품 검색", "Search stories")}</label>
            <div className="flex gap-2">
              <input id="not-found-search" name="q" type="search" required maxLength={120} placeholder={bi("작품 제목이나 작가 이름", "Story title or author")} className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent sm:text-sm" />
              <button type="submit" className={buttonClass({ variant: "quiet", className: "min-h-11 shrink-0 gap-2" })}><Search size={16} aria-hidden="true" />{bi("검색", "Search")}</button>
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
