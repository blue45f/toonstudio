import { ArrowLeft, ChevronRight } from "lucide-react";
import { useLocation, useParams } from "react-router-dom";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { resolveCatalogReturnTarget } from "@/shared/navigation/catalog-return-context";
import Link from "@/shared/navigation/router-link";

import "./catalog-reading-room.css";

const bi = (ko: string, en: string) =>
  translateBilingualValueForActiveLocale("TitleDetailBreadcrumb", ko, en);

/**
 * 작품 상세 상단 탐색 경로 — 진입한 목록·필터·검색·랭킹·캘린더 맥락을 유지한 채 되돌아가며,
 * 직접 주소로 들어온 경우에도 기본 목록(/explore)과 작품 찾기(/discover) 경로를 함께 연다.
 */
export function TitleDetailBreadcrumb({ title }: { title?: string }) {
  useBilingualI18nRevision();
  const location = useLocation();
  const { slug } = useParams<{ slug?: string }>();
  const current = title || bi("작품 상세", "Story details");
  const searchParams = new URLSearchParams(location.search);
  const stateReturnTo =
    location.state && typeof location.state === "object" && "catalogReturnTo" in location.state
      ? (location.state as { catalogReturnTo?: unknown }).catalogReturnTo
      : undefined;
  const resolvedSlug = slug ?? location.pathname.match(/^\/title\/([^/]+)/u)?.[1];
  const origin = resolveCatalogReturnTarget({
    slug: resolvedSlug,
    stateReturnTo,
    queryReturnTo: searchParams.get("from") ?? searchParams.get("returnTo"),
  });

  return (
    <nav
      aria-label={bi("작품 탐색 경로", "Story navigation")}
      className="catalog-room-breadcrumb relative mb-5 flex min-w-0 flex-wrap items-center justify-between gap-2"
    >
      <ol className="flex min-w-0 items-center gap-2 text-sm">
        <li className="shrink-0">
          <Link
            href={origin.href}
            className="-ml-2 inline-flex min-h-12 min-w-12 [min-block-size:3rem]! items-center gap-1.5 rounded-lg px-2 text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {bi(origin.labelKo, origin.labelEn)}
          </Link>
        </li>
        <li aria-hidden="true" className="shrink-0 text-fg-3"><ChevronRight size={14} /></li>
        <li aria-current="page" className="min-w-0 truncate text-fg-3" title={current}>{current}</li>
      </ol>
      <div className="flex shrink-0 items-center gap-1 text-xs text-fg-3">
        {!origin.href.startsWith("/discover") ? (
          <Link
            href="/discover"
            className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {bi("작품 찾기", "Discover")}
          </Link>
        ) : null}
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {bi("홈", "Home")}
        </Link>
      </div>
    </nav>
  );
}
