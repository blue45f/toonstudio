export type SiteArtCardId =
  | "nb-discover-spotlight"
  | "nb-explore-spectrum"
  | "nb-ranking-constellation"
  | "nb-library-archive"
  | "nb-create-canvas"
  | "nb-planning-storylab"
  | "nb-spatial-stage"
  | "nb-production-control"
  | "nb-market-atelier"
  | "nb-learn-academy"
  | "nb-community-plaza"
  | "nb-showcase-premiere"
  | "nb-workflow-bridge"
  | "nb-manage-vault"
  | "nb-play-fortune"
  | "nb-trust-sanctuary";

/** 머리글 그림과 아래쪽 바로가기가 같은 공간을 안내해야 한다. */
export function siteArtCardIdForPath(pathname: string): SiteArtCardId {
  const clean = (pathname.split(/[?#]/, 1)[0] || "/").toLowerCase();

  if (clean === "/" || clean.startsWith("/workflow")) {
    return "nb-workflow-bridge";
  }
  if (clean.startsWith("/explore") || clean.startsWith("/genres") || clean.startsWith("/search")) {
    return "nb-explore-spectrum";
  }
  if (clean.startsWith("/ranking") || clean.startsWith("/calendar") || clean.startsWith("/schedule")) {
    return "nb-ranking-constellation";
  }
  if (clean.startsWith("/library") || clean.startsWith("/bookmarks") || clean.startsWith("/history")) {
    return "nb-library-archive";
  }
  if (clean.startsWith("/discover") || clean.startsWith("/webtoon") || clean.startsWith("/series")) {
    return "nb-discover-spotlight";
  }
  if (clean.startsWith("/story-lab") || clean.startsWith("/novel") || clean.startsWith("/planning")) {
    return "nb-planning-storylab";
  }
  if (clean.startsWith("/studio/3d") || clean.startsWith("/studio/bg3d") || clean.startsWith("/world") || clean.startsWith("/spatial")) {
    return "nb-spatial-stage";
  }
  if (clean.startsWith("/studio/ai-lab")) {
    return "nb-create-canvas";
  }
  if (
    clean.startsWith("/production") ||
    clean.startsWith("/studio/publish") ||
    /^\/studio\/p\/[^/]+\/(?:review|export|production)(?:\/|$)/u.test(clean) ||
    clean.startsWith("/quality") ||
    clean.startsWith("/ops") ||
    clean.startsWith("/publish")
  ) {
    return "nb-production-control";
  }
  if (clean.startsWith("/create") || clean.startsWith("/studio")) {
    return "nb-create-canvas";
  }
  if (clean.startsWith("/market") || clean.startsWith("/asset-fit") || clean.startsWith("/goods")) {
    return "nb-market-atelier";
  }
  if (
    clean.startsWith("/learn") ||
    clean.startsWith("/trace") ||
    clean.startsWith("/academy") ||
    clean.startsWith("/encyclopedia") ||
    clean.startsWith("/cliche")
  ) {
    return "nb-learn-academy";
  }
  if (clean.startsWith("/community") || clean.startsWith("/league") || clean.startsWith("/cafe")) {
    return "nb-community-plaza";
  }
  if (clean.startsWith("/showcase") || clean.startsWith("/collab")) {
    return "nb-showcase-premiere";
  }
  if (
    clean === "/home" ||
    clean === "/my" ||
    clean.startsWith("/my/") ||
    clean.startsWith("/devices") ||
    clean.startsWith("/watch") ||
    clean.startsWith("/my-space") ||
    (clean === "/me" || clean.startsWith("/me/")) ||
    clean.startsWith("/creator") ||
    clean.startsWith("/onboarding")
  ) {
    return "nb-manage-vault";
  }
  if (clean.startsWith("/play") || clean.startsWith("/fortune") || clean.startsWith("/cut-play")) {
    return "nb-play-fortune";
  }
  if (
    clean.startsWith("/membership") ||
    clean.startsWith("/pricing") ||
    clean.startsWith("/security") ||
    clean.startsWith("/accessibility") ||
    clean.startsWith("/trust") ||
    clean.startsWith("/terms") ||
    clean.startsWith("/privacy")
  ) {
    return "nb-trust-sanctuary";
  }

  if (clean.startsWith("/admin")) {
    return "nb-production-control";
  }

  return "nb-workflow-bridge";
}
