import type { SiteRouteVisualKind } from "@/shared/lib/site-route-visual";
import { type SiteArtCardId, siteArtCardIdForPath } from "./site-art-routes";

export type { SiteArtCardId } from "./site-art-routes";

export type ContextualSubNavGroupId = "discover" | "create" | "production" | "ecosystem" | "academy" | "personal";

export interface IllustratedCardMeta {
  readonly cardId: SiteArtCardId;
  readonly src320: string;
  readonly src640: string;
  readonly srcSet: string;
  readonly atelierModelLabel: string;
  readonly stageBadge: { readonly ko: string; readonly en: string };
}

const SECTIONS: Record<SiteArtCardId, readonly [string, string]> = {
  "nb-discover-spotlight": ["작품 찾기", "Discover"],
  "nb-explore-spectrum": ["장르별 탐색", "Explore"],
  "nb-ranking-constellation": ["랭킹과 연재일", "Rankings & releases"],
  "nb-library-archive": ["내 서재", "Library"],
  "nb-create-canvas": ["웹툰 만들기", "Create"],
  "nb-planning-storylab": ["기획과 콘티", "Story planning"],
  "nb-spatial-stage": ["가상 스튜디오", "Virtual studio"],
  "nb-production-control": ["연재 관리", "Manage series"],
  "nb-market-atelier": ["소재 마켓", "Asset market"],
  "nb-learn-academy": ["배우기", "Learn"],
  "nb-community-plaza": ["커뮤니티", "Community"],
  "nb-showcase-premiere": ["작품 전시", "Showcase"],
  "nb-workflow-bridge": ["툰스튜디오", "ToonStudio"],
  "nb-manage-vault": ["내 공간", "Personal space"],
  "nb-play-fortune": ["잠깐 쉬기", "Take a break"],
  "nb-trust-sanctuary": ["이용 안내", "Help & plans"],
};

function meta(cardId: SiteArtCardId): IllustratedCardMeta {
  const [ko, en] = SECTIONS[cardId] ?? SECTIONS["nb-workflow-bridge"];
  const base = `/assets/site-experience/site-art-v1/cards/${cardId}`;
  return { cardId, src320: `${base}-320.webp`, src640: `${base}-640.webp`, srcSet: `${base}-320.webp 320w, ${base}-640.webp 640w`, atelierModelLabel: en, stageBadge: { ko, en } };
}

const ROUTE_MAP: Record<SiteRouteVisualKind, SiteArtCardId> = {
  workflow: "nb-workflow-bridge", discover: "nb-discover-spotlight", create: "nb-create-canvas",
  planning: "nb-planning-storylab", spatial: "nb-spatial-stage", assets: "nb-market-atelier",
  production: "nb-production-control", review: "nb-production-control", publish: "nb-showcase-premiere",
  learn: "nb-learn-academy", connect: "nb-community-plaza", manage: "nb-manage-vault",
  trust: "nb-trust-sanctuary", play: "nb-play-fortune",
};

const SUBNAV_MAP: Record<string, SiteArtCardId> = {
  discover: "nb-discover-spotlight", create: "nb-create-canvas", production: "nb-production-control",
  ecosystem: "nb-market-atelier", academy: "nb-learn-academy", personal: "nb-manage-vault",
};

export const resolveIllustratedCardMetaForRouteVisual = (k: SiteRouteVisualKind) => meta(ROUTE_MAP[k] ?? "nb-workflow-bridge");
export const resolveSiteArtCardMetaForSubNavGroup = (g: string) => meta(SUBNAV_MAP[g] ?? "nb-workflow-bridge");

export function resolveIllustratedCardMetaForPath(pathname: string): IllustratedCardMeta {
  return meta(siteArtCardIdForPath(pathname));
}

export { meta as siteArtCardMeta };
