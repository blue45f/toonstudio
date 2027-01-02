import { useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useEffect } from "react";

import "./reference-labels";
import { ensureCutsLabels } from "@/domains/cuts/cuts-labels";
import { ensureNewsletterLabels } from "@/domains/newsletter/newsletter-labels";
import { ensureCharacterChatLabels } from "@/domains/character-chat/character-chat-labels";
import { shouldAppRouterOwnDocumentTitle } from "./app-route-title-ownership";
import { CREATOR_RESOURCE_TITLE_PAIRS } from "./creator-resource-titles";
import type { RouteTitlePair } from "./creator-resource-titles";

import { useI18n, useT } from "@/shared/lib/i18n";
import { decodePathSegment } from "@/shared/lib/decode-path-segment";
import { resolveSiteRouteAuthority } from "@/shared/lib/site-route-authority";
import { canonicalSitePath } from "@/shared/lib/site-route-metadata";
import { isStudioRoutePathname } from "./studio-route-predicates";
import { PRODUCT_IDENTITY, resolveProductLocale } from "@/shared/lib/product-identity";
import type { ProductLocale } from "@/shared/lib/product-identity";

ensureCutsLabels();
ensureNewsletterLabels();
ensureCharacterChatLabels();

// Static route browser titles. Detail pages that own richer content titles remain responsible for
// updating the document, while this table still provides an accessible route-level fallback.
export const STATIC_TITLES: Record<string, string> = {
  "/": "",
  "/ranking": "route.ranking",
  "/search": "route.search",
  "/references": "route.references",
  "/recommend": "route.recommend",
  "/explore": "route.explore",
  "/random": "route.random",
  "/feedback": "route.feedback",
  "/tags": "route.tags",
  "/calendar": "route.calendar",
  "/reviews": "route.reviews",
  "/community": "route.community",
  "/community/cafes": "route.community_cafes",
  "/market": "route.market",
  "/market/browse": "route.marketBrowse",
  "/market/publish": "route.marketPublish",
  "/market/manage": "route.marketManage",
  "/market/library": "route.marketLibrary",
  "/market/wishlist": "route.marketWishlist",
  "/admin/community": "route.adminCommunity",
  "/admin/members": "route.adminMembers",
  "/library": "route.library",
  "/offline": "route.offline",
  "/notifications": "route.notifications",
  "/cuts": "route.cuts",
  "/cuts/studio": "route.cutsStudio",
  "/cuts/rewards": "route.cutsRewards",
  "/newsletter": "route.newsletter",
  "/newsletter/compose": "route.newsletterCompose",
  "/newsletter/unsubscribe": "route.newsletterUnsubscribe",
  "/character-chat": "route.characterChat",
  "/character-chat/manage": "route.characterChatManage",
  "/onboarding/taste": "route.recommend",
  "/compare": "route.compare",
  "/compare/studio": "route.compareStudio",
  "/tech": "route.techShowcase",
  "/insights": "route.insights",
  "/authors": "route.authors",
  "/news": "route.news",
  "/about": "route.about",
  "/about/workflow": "route.aboutWorkflow",
  "/about/technology": "route.technology",
  "/about/technology/architecture": "route.technologyArchitecture",
  "/about/technology/libraries": "route.technologyLibraries",
  "/about/technology/story": "route.technologyStory",
  "/about/technology/guides": "route.technologyGuides",
  "/about/technology/references": "route.technologyReferences",
  "/about/technology/field-notes": "route.technologyFieldNotes",
  "/about/technology/deck": "route.technologyDeck",
  "/about/technology/videos": "route.technologyVideos",
  "/about/technology/licenses": "route.technologyLicenses",
  "/about/technology/glossary": "route.technologyGlossary",
  "/about/technology/atlas": "route.technologyAtlas",
  "/about/principles": "route.aboutPrinciples",
  "/about/technology/playbook": "route.technologyPlaybook",
  "*": "page.notFound.title",
  "/design": "route.design",
  "/sitemap": "route.sitemap",
  "/guide": "route.guide",
  "/settings": "route.settings",
  "/settings/ai": "route.settingsAi",
  "/settings/integrations": "route.settingsIntegrations",
  "/settings/api-keys": "route.settingsApiKeys",
  "/pricing": "route.pricing",
  "/production/workspaces": "route.production",
  "/production/workspaces/join": "route.production",
  "/production/pinned-review": "route.production",
  "/admin": "route.admin",
  "/terms": "route.terms",
  "/privacy": "route.privacy",
  "/copyright": "route.copyright",
  "/contact": "route.contact",
  "/business": "route.business",
  "/support-us": "route.supportUs",
  "/support-creators": "route.creatorSupport",
  "/support": "route.support",
  "/create": "route.createStart",
  "/publish": "route.serialCenter",
  "/studio": "route.myWork",
  "/shaper": "route.shaper",
  "/fortune": "route.fortune",
  "/play": "route.play",
};

type Translator = ReturnType<typeof useT>;

/** 표에 없는 동적 경로의 제목 쌍. 경로 표와 같은 이름을 쓴다. */
const TEAM_JOIN_TITLE: RouteTitlePair = ["팀 합류", "Join a team"];
const TEAM_PEOPLE_TITLE = CREATOR_RESOURCE_TITLE_PAIRS["/team/people"]!;
const TEAM_RECRUITING_TITLE = CREATOR_RESOURCE_TITLE_PAIRS["/team/recruiting"]!;
const COLLABORATE_TITLE = CREATOR_RESOURCE_TITLE_PAIRS["/collaborate"]!;
const PUBLIC_PROFILE_TITLE = CREATOR_RESOURCE_TITLE_PAIRS["/me"]!;
const SHOWCASE_TITLE = CREATOR_RESOURCE_TITLE_PAIRS["/showcase"]!;
const MESSAGES_TITLE: RouteTitlePair = ["메시지", "Messages"];
const ACCOUNT_TITLE: RouteTitlePair = ["계정", "Account"];

/** 공유 titleKey를 쓰거나 정본 라벨을 바로 노출해야 하는 권위 라우트 ID. */
const AUTHORITY_LABEL_TITLE_IDS = new Set([
  "workspace-home",
  "workspace-team",
  "production-projects",
  "my-space",
  "discover-hub",
  "learn-academy",
]);

export function resolveRouteTitle(pathname: string, t: Translator, productLocale?: ProductLocale): string {
  const canonicalPath = canonicalSitePath(pathname);
  if (canonicalPath === "/" || canonicalPath === "/about/studio") return productLocale ? PRODUCT_IDENTITY[productLocale].seoTitle : `${t("app.name")} · ${t("home.creatorTitle")}`;
  // 언어를 모르면(번역기만 받은 호출) 한국어 제목을 쓴다.
  const pick = (title: RouteTitlePair) => title[productLocale === "en" ? 1 : 0];
  const authority = resolveSiteRouteAuthority(canonicalPath);
  if (authority) {
    if (AUTHORITY_LABEL_TITLE_IDS.has(authority.id)) {
      return productLocale === "en" ? authority.label.en : authority.label.ko;
    }
    return t(authority.titleKey);
  }
  if (Object.hasOwn(CREATOR_RESOURCE_TITLE_PAIRS, canonicalPath)) return pick(CREATOR_RESOURCE_TITLE_PAIRS[canonicalPath]!);
  if (canonicalPath in STATIC_TITLES) {
    const titleKey = STATIC_TITLES[canonicalPath];
    return titleKey ? t(titleKey) : t("app.name");
  }
  if (canonicalPath.startsWith("/lists/")) return t("route.library");
  if (canonicalPath.startsWith("/author/")) return decodePathSegment(canonicalPath.slice(8));
  if (canonicalPath.startsWith("/pencafe/")) return `${decodePathSegment(canonicalPath.slice(9))} ${t("route.pencafeSuffix")}`;
  // 합류 시트는 초대 링크로 처음 온 사람의 화면이라 관리자 화면과 제목을 나눈다.
  if (canonicalPath === "/team/people/join") return pick(TEAM_JOIN_TITLE);
  if (canonicalPath.startsWith("/team/people")) return pick(TEAM_PEOPLE_TITLE);
  if (canonicalPath.startsWith("/team/recruiting")) return pick(TEAM_RECRUITING_TITLE);
  if (canonicalPath.startsWith("/collaborate/")) return pick(COLLABORATE_TITLE);
  if (canonicalPath.startsWith("/community/")) return t("route.community");
  if (canonicalPath.startsWith("/market/")) return t("route.market");
  if (canonicalPath.startsWith("/showcase/")) return pick(SHOWCASE_TITLE);
  if (canonicalPath.startsWith("/messages")) return pick(MESSAGES_TITLE);
  if (canonicalPath.startsWith("/auth/")) return pick(ACCOUNT_TITLE);
  if (canonicalPath.startsWith("/production/workspaces/")) return t("route.production");
  if (canonicalPath.startsWith("/production/review/")) return t("route.production");
  if (canonicalPath.startsWith("/admin/")) return t("route.admin");
  if (canonicalPath === "/me" || canonicalPath.startsWith("/me/")) return pick(PUBLIC_PROFILE_TITLE);
  if (isStudioRoutePathname(canonicalPath)) return t("route.studio");
  return t("app.name");
}

export function useRouteTitle(pathname: string, search: string): string {
  useBilingualI18nRevision();
  const t = useT();
  const language = useI18n((state) => state.lang);
  const title = resolveRouteTitle(pathname, t, resolveProductLocale(language));
  useEffect(() => {
    if (!shouldAppRouterOwnDocumentTitle({ pathname, search })) return;
    if (["/", "/about/studio"].includes(canonicalSitePath(pathname))) {
      document.title = title;
      return;
    }
    document.title = title === t("app.name") ? title : `${title} · ${t("app.name")}`;
  }, [pathname, search, t, title]);
  return title;
}
