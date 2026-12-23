import type { SceneId } from "./scene/scene-media";

/** 소개 카드에 넘어오는 옛 그림 이름과, 그 자리에 보일 장면. 그림 결을 한 벌로 맞춘다. */
export const ATELIER_HERO_SCENES = {
  "a11y-guide": "together", "account-settings": "adjust", "ai-settings": "adjust", "api-key-hub": "key",
  "asset-points": "shells", "authors-directory": "cards", "automation-hub": "engine", "branching-cuttoon": "signpost",
  "brush-lab": "brushes", "cafe-detail": "cafe", "cafe-manage": "cafe", cafes: "cafe", "career-gallery": "gallery",
  "catalog-insights": "bars", "catalog-references": "museum", "catalog-research": "museum", "character-chat": "alive",
  "character-convert": "figure", "character-onboarding": "alive", "character-sculpt": "figure",
  "collab-recruiting": "pinboard", "collaboration-hub": "together", "community-events": "fest",
  "community-lounge": "cafe", "compare-works": "weigh", "content-packs": "store", "contract-checklist": "check",
  "create-challenges": "dice", "create-series": "pile", "create-start": "pier", "create-work": "draw",
  "creation-share": "share", "creator-analytics": "bars", "creator-directory": "crew", "creator-growth-lab": "summit",
  "creator-membership": "ring", "creator-revenue": "shells", "creator-showcase": "gallery", "creator-support": "ring",
  "cuts-rewards": "shells", "cuts-studio": "slice", "design-system": "types", "developer-platform": "engine",
  "discover-hub": "seek", "early-access": "key", "easy-comic": "panel", "education-hub": "lesson",
  "eng-field-notes": "history", "eng-licenses": "lock", "events-hub": "fest", "explore-genre": "sky",
  "external-review": "note", "fandom-cosplay": "figure", "features-overview": "desk", "global-books": "shelf",
  "growth-ip": "summit", "help-center": "ring", "hiring-positions": "baton", "immersive-hub": "popup",
  "infra-arch": "store", "integration-center": "pair", "learn-classes": "lesson", "learn-classroom": "lesson",
  "learn-trace-direction": "trace", "learning-resources": "shelf", "library-shelf": "shelf",
  "market-authority": "stall", "market-browse": "stall", "market-checkout": "basket", "market-cloud-library": "store",
  "market-compare": "weigh", "market-fit-lab": "dial", "market-home": "stall", "market-orders": "basket",
  "market-seller": "stall", "market-wishlist": "basket", "membership-usage": "store", "motion-webtoon": "film",
  "multi-device": "screens", "my-memberships": "cards", "my-newsletters": "letters", "my-space": "shelf",
  "news-editorial": "kiosk", "notification-center": "bell", "notification-settings": "bell", "open-creation": "share",
  "open-data-lab": "dial", "organization-home": "door", "pdf-workbench": "press", "personal-inference": "lock",
  "pinned-review": "note", play: "arcade", "product-tour": "courier", "production-landing": "relay",
  "project-library": "shelf", "promotion-board": "pinboard", "publish-center": "press",
  "publishing-checklist": "check", "random-pick": "dice", "ranking-transparent": "podium", "reader-guide": "signpost",
  "reader-reviews": "letters", "recommend-curated": "cards", "reference-assets": "museum", "research-hub": "seek",
  "role-workspace": "crew", "search-hub": "seek", "service-status": "umbrella", "spatial-reader": "popup",
  "story-lab": "puppets", "story-tools": "story", "studio-asset-hub": "drawer", "studio-benchmark": "weigh",
  "studio-generative": "layer", "studio-lift3d": "model", "studio-manual": "guide", "studio-mcp": "engine",
  "studio-music": "record", "studio-new": "panel", "studio-poser": "pose", "studio-promo": "cinema",
  "studio-templates": "panel", "studio-toolchain": "engine", "tags-index": "types", "team-join": "door",
  "team-workspace": "crew", "technology-overview": "engine", "timelapse-gallery": "film", "virtual-space": "door",
  "webtoon-career": "map", "webtoon-process": "map",
} as const satisfies Record<string, SceneId>;

const HERO_PICTURE = /\/atelier-page-heroes\/(?:hero-)?([a-z0-9-]+?)(?:-hero)?\.webp$/u;

/** 짝이 없는 그림이면 undefined. 그때는 넘어온 그림을 그대로 쓴다. */
export function sceneForHeroPicture(src: string): SceneId | undefined {
  const name = HERO_PICTURE.exec(src)?.[1];
  return name !== undefined && Object.hasOwn(ATELIER_HERO_SCENES, name)
    ? ATELIER_HERO_SCENES[name as keyof typeof ATELIER_HERO_SCENES]
    : undefined;
}
