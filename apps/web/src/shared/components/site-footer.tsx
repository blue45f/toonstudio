import { ArrowRight, ChevronDown, Languages } from "lucide-react";

import {
  SITE_NAVIGATION_ITEMS,
  SITE_UTILITY_NAVIGATION,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { resolveNavigationGroupsFor } from "./site-navigation-order";
import { ToonStudioBrand } from "./toonstudio-brand";

import { useI18n, useT } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { usePathname } from "@/shared/navigation/navigation";
import Link from "@/shared/navigation/router-link";

import "./site-footer.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("site-footer", ko, en);

const META_LINKS = [
  { key: "footer.link.about", href: "/about" },
  { key: "footer.link.features", href: "/features" },
] as const;

/**
 * 푸터 묶음은 앞의 몇 개만 보이고 나머지는 그 묶음의 사이트맵(/sitemap/<묶음>)에서 닿는다.
 * '제작 기술'(/about/technology)은 기술 문서로 들어가는 한 줄이라 늘 남긴다
 * (기술 비교·인프라 문서 열세 쪽은 그 화면과 사이트맵·메뉴 검색에서 닿는다).
 */
const FOOTER_GROUP_LINK_LIMIT = 4;
const FOOTER_PINNED_IDS: ReadonlySet<string> = new Set(["technology"]);

function footerGroupItems<T extends { readonly id: string; readonly href: string }>(items: readonly T[]) {
  const pinned = items.filter((item) => FOOTER_PINNED_IDS.has(item.id));
  const shown = [...items.filter((item) => !FOOTER_PINNED_IDS.has(item.id)).slice(0, FOOTER_GROUP_LINK_LIMIT - pinned.length), ...pinned];
  return { shown, hasMore: shown.length < items.length };
}

/** 바닥 한 줄: 약관 · 개인정보 · 문의 · 언어. 나머지 정책·안내는 접힌 '서비스 정보' 안에 그대로 있다. */
const LINE_LINKS = [
  { key: "footer.link.terms", href: "/terms" },
  { key: "footer.link.privacy", href: "/privacy" },
] as const;

/** 디렉터리 그룹은 단일 지도를 사용하고 푸터 바로가기는 도착 화면을 명시한다. */
export function SiteFooter() {
  useBilingualI18nRevision();
  const language = useI18n((state) => state.lang);
  const setLang = useI18n((state) => state.setLang);
  const korean = language.startsWith("ko");
  const locale = siteNavigationLocale(language);
  const t = useT();
  const pathname = canonicalSitePath(usePathname());
  // 하단 탭이 있는 폭에서는 탭 높이 변수 하나만큼 비운다(홈 포함, 탭이 없으면 0).
  const mobileBottomPadding = "pb-[var(--site-bottom-tabs-height,0px)]";
  const current = (href: string) => pathname === href ? "page" : undefined;
  const year = new Date().getFullYear();
  const { make, help, allMenu: sitemap } = SITE_NAVIGATION_ITEMS;
  const navigationGroups = resolveNavigationGroupsFor();
  return (
    <footer data-site-chrome="footer" className={`site-footer ${mobileBottomPadding} min-[1024px]:pb-0`}>
      <div className="site-footer__inner">
        <div className="site-footer__line">
          <nav aria-label={bi("이용 정책", "Policies")}>
            {LINE_LINKS.map((link) => <Link key={link.href} href={link.href} aria-current={current(link.href)}>{t(link.key)}</Link>)}
            <Link href="/contact" aria-current={current("/contact")}>{bi("문의", "Contact")}</Link>
          </nav>
          <button
            type="button"
            className="site-footer__language"
            lang={korean ? "en" : "ko"}
            onClick={() => setLang(korean ? "en" : "ko")}
          >
            <Languages size={16} strokeWidth={1.5} aria-hidden="true" />
            {korean ? "English" : "Korean"}
          </button>
        </div>
        <details className="site-footer__more">
          <summary className="min-h-11 [word-break:keep-all]">{bi("서비스 정보", "About this service")}<ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></summary>
          <div className="site-footer__story-band">
            <Link href="/" className="site-footer__brand min-h-11" aria-label={bi("ToonStudio 홈", "ToonStudio home")}>
              <ToonStudioBrand wordmarkClassName="site-footer__wordmark" />
            </Link>
            <p className="site-footer__story [word-break:keep-all]">
              <span>{bi("한 컷의 영감부터 3D 무대·작화·연재·독자 발견까지 잇는 웹툰 아틀리에.", "A webtoon atelier connecting a single panel's spark to 3D staging, drawing, serialization and reader discovery.")}</span>
            </p>
            <Link href={make.href} className="site-footer__create min-h-11 [word-break:keep-all]">
              {siteNavigationText(make.label, locale)}<ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
          </div>
          <nav className="site-footer__quick [word-break:keep-all]" aria-label={bi("도움말과 사이트맵", "Help and sitemap")}>
            <Link href={help.href} aria-current={current(help.href)}>{siteNavigationText(help.label, locale)}</Link>
            <Link href="/install" aria-current={current("/install")}>{bi("앱 설치", "Install the app")}</Link>
            <Link href={sitemap.href} aria-current={current(sitemap.href)}>{t("footer.link.sitemap")}<ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" /></Link>
          </nav>
          <div className="site-footer__navigation">
            <div className="site-footer__introduction [word-break:keep-all]">
              <nav className="site-footer__utilities" aria-label={bi("계정과 환경 설정", "Account and preferences")}>
                {SITE_UTILITY_NAVIGATION.map((item) => {
                  const Icon = item.icon;
                  return <Link key={item.id} href={item.href}>
                    <Icon size={16} strokeWidth={1.5} aria-hidden="true" />{siteNavigationText(item.label, locale)}
                  </Link>;
                })}
              </nav>
            </div>

            {navigationGroups.map((group) => {
              const { shown, hasMore } = footerGroupItems(group.items);
              const groupLabel = siteNavigationText(group.label, locale);
              return <nav key={group.id} aria-labelledby={`footer-nav-${group.id}`} className="site-footer__group">
                <h2 id={`footer-nav-${group.id}`}>{groupLabel}</h2>
                <ul>
                  {shown.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} title={siteNavigationText(item.description, locale)}>
                        {siteNavigationText(item.label, locale)}
                      </Link>
                    </li>
                  ))}
                  {hasMore ? <li>
                    <Link href={`/sitemap/${group.id}`} className="site-footer__group-more" aria-label={bi(`${groupLabel} 전체 보기`, `All in ${groupLabel}`)}>
                      {bi("전체 보기", "See all")}
                    </Link>
                  </li> : null}
                </ul>
              </nav>;
            })}
          </div>

          <div className="site-footer__meta">
            {/* 서비스 안내 다섯 줄. 연동·기기·기술 비교·홍보 자료 같은 문서는 전체 메뉴(검색)와 사이트맵에서 닿는다. */}
            <nav aria-label={bi("도움과 서비스 안내", "Help and service information")}>
              {META_LINKS.map((link) => <Link key={link.href} href={link.href}>{t(link.key)}</Link>)}
              <Link href="/about/principles">{bi("제품 원칙", "Product principles")}</Link>
              <Link href="/pricing">{bi("요금제", "Pricing")}</Link>
              <Link href="/product-tour">{bi("제품 투어", "Product tour")}</Link>
            </nav>
          </div>
          <div className="site-footer__meta">
            <nav aria-label={bi("권리와 접근성", "Rights and accessibility")}>
              <Link href="/copyright" aria-current={current("/copyright")}>{t("footer.link.copyright")}</Link>
              <Link href="/accessibility" aria-current={current("/accessibility")}>{bi("접근성", "Accessibility")}</Link>
            </nav>
            <small>{t("footer.copyrightLine").replace("{year}", String(year))}</small>
          </div>
        </details>
      </div>
    </footer>
  );
}
