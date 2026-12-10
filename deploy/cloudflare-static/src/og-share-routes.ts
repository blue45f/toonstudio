import {
  RESERVED_COLLABORATION_SEGMENTS,
  RESERVED_CREATE_SEGMENTS,
  RESERVED_PROMOTION_SEGMENTS,
  parsePublicSharePath,
} from "../../../packages/core/src/public-share-path";

/** Worker만 필요한 경로 분기를 앱의 초기 로딩 코드에 추가하지 않는다. 예약어는 공용 parser와 공유한다. */
function isReservedPublicSharePath(pathname: string): boolean {
  const slash = pathname.lastIndexOf("/");
  const value = decodePathSegment(pathname.slice(slash + 1));
  if (value === null) return false;
  switch (pathname.slice(0, slash)) {
    case "/create": return RESERVED_CREATE_SEGMENTS.has(value);
    case "/collaborate": return RESERVED_COLLABORATION_SEGMENTS.has(value);
    case "/community/promote": return RESERVED_PROMOTION_SEGMENTS.has(value);
    default: return false;
  }
}

function hasExactlyOneEncodedSegment(
  pathname: string,
  prefix: string,
): boolean {
  if (!pathname.startsWith(prefix)) return false;
  const segment = pathname.slice(prefix.length);
  return segment.length > 0 && !segment.includes("/");
}

function isCreatorWorkOgPath(pathname: string): boolean {
  if (!hasExactlyOneEncodedSegment(pathname, "/create/")) return false;
  return !isReservedPublicSharePath(pathname);
}

function isCollaborationOgPath(pathname: string): boolean {
  if (!hasExactlyOneEncodedSegment(pathname, "/collaborate/")) return false;
  return !isReservedPublicSharePath(pathname);
}

function isPromotionOgPath(pathname: string): boolean {
  if (!hasExactlyOneEncodedSegment(pathname, "/community/promote/")) return false;
  return !isReservedPublicSharePath(pathname);
}

export function isOgPagePath(pathname: string): boolean {
  return hasExactlyOneEncodedSegment(pathname, "/title/")
    || pathname === "/market"
    || pathname === "/market/browse"
    || hasExactlyOneEncodedSegment(pathname, "/market/resource/")
    || isCreatorWorkOgPath(pathname)
    || hasExactlyOneEncodedSegment(pathname, "/create/series/")
    || hasExactlyOneEncodedSegment(pathname, "/showcase/work/")
    || hasExactlyOneEncodedSegment(pathname, "/showcase/series/")
    || hasExactlyOneEncodedSegment(pathname, "/u/")
    || hasExactlyOneEncodedSegment(pathname, "/author/")
    || hasExactlyOneEncodedSegment(pathname, "/community/post/")
    || hasExactlyOneEncodedSegment(pathname, "/community/cafes/")
    || hasExactlyOneEncodedSegment(pathname, "/pencafe/")
    || isCollaborationOgPath(pathname)
    || isPromotionOgPath(pathname)
    || pathname === "/ranking"
    || pathname === "/play";
}

function decodePathSegment(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function mappedSegment(
  pathname: string,
  prefix: string,
  key: string,
): URLSearchParams | null {
  if (!hasExactlyOneEncodedSegment(pathname, prefix)) return null;
  const value = decodePathSegment(pathname.slice(prefix.length));
  return value ? new URLSearchParams({ [key]: value }) : null;
}

export function mapDynamicPath(requestUrl: URL): URLSearchParams | null {
  const { pathname } = requestUrl;
  if (pathname === "/market") {
    return new URLSearchParams({ marketPage: "home" });
  }
  if (pathname === "/market/browse") {
    return new URLSearchParams({ marketPage: "browse" });
  }
  if (pathname === "/ranking" || pathname === "/play") {
    return new URLSearchParams({ staticPage: pathname.slice(1) });
  }
  if (pathname.startsWith("/market/resource/")) {
    return mappedSegment(pathname, "/market/resource/", "marketResourceId");
  }
  if (pathname.startsWith("/title/")) {
    return mappedSegment(pathname, "/title/", "slug");
  }
  if (pathname.startsWith("/create/series/")) {
    return mappedSegment(pathname, "/create/series/", "creatorSeriesId");
  }
  if (pathname.startsWith("/showcase/series/")) {
    return mappedSegment(pathname, "/showcase/series/", "creatorSeriesId");
  }
  if (pathname.startsWith("/showcase/work/")) {
    return mappedSegment(pathname, "/showcase/work/", "creatorWorkId");
  }
  if (isCreatorWorkOgPath(pathname)) {
    return mappedSegment(pathname, "/create/", "creatorWorkId");
  }
  if (pathname.startsWith("/u/")) {
    return mappedSegment(pathname, "/u/", "profileUserId");
  }
  if (pathname.startsWith("/author/")) {
    return mappedSegment(pathname, "/author/", "authorName");
  }
  if (pathname.startsWith("/community/post/")) {
    return mappedSegment(pathname, "/community/post/", "communityPostId");
  }
  if (pathname.startsWith("/community/cafes/")) {
    return mappedSegment(pathname, "/community/cafes/", "communityCafeSlug");
  }
  if (pathname.startsWith("/pencafe/")) {
    return mappedSegment(pathname, "/pencafe/", "pencafeName");
  }
  if (isCollaborationOgPath(pathname)) {
    return mappedSegment(pathname, "/collaborate/", "collaborationPostId");
  }
  if (isPromotionOgPath(pathname)) {
    return mappedSegment(pathname, "/community/promote/", "promotionPostId");
  }
  if (parsePublicSharePath(requestUrl.pathname)) {
    return new URLSearchParams({ publicPath: requestUrl.pathname });
  }
  return null;
}
