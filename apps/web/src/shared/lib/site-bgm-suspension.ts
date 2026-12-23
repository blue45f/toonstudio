/** 앞머리가 같은 주소인지 본다. "/play"는 "/play"와 "/play/…"에만 맞는다. */
export function hasPathPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** 사이트 음악을 멈추는 까닭. 안내 문장은 음악 판이 있는 site-background-music에 있다. */
export type SiteBgmSuspension = "making-audio" | "own-timeline" | "talking" | "virtual-space" | "video" | "account";

/**
 * 사이트 음악을 멈추는 화면이면 까닭을, 아니면 null을 돌려준다.
 * 모든 방문자가 받는 화면 틀이 이 규칙만 쓰므로 곡 목록이 있는 site-background-music과 따로 둔다.
 */
export function siteBgmSuspension(pathname: string): SiteBgmSuspension | null {
  const path = pathname.split("?")[0]?.split("#")[0] || "/";
  if (hasPathPrefix(path, ["/studio/assets/audio", "/music"])) return "making-audio";
  if (hasPathPrefix(path, ["/studio/animatic", "/studio/motion-webtoon", "/studio/promo", "/studio/spatial", "/studio/live", "/create/promo", "/showcase/promo", "/read/spatial"])) return "own-timeline";
  if (hasPathPrefix(path, ["/play", "/messages", "/collaboration"])) return "talking";
  // 가상 스튜디오는 자체 공간 사운드·근접 음성이 있고, 화면 하단을 이동 조작과 HUD가 사용한다.
  if (hasPathPrefix(path, ["/studio/space", "/home", "/hub", "/team"]) || /^\/studio\/p\/[^/]+\/space(?:\/|$)/u.test(path)) {
    return "virtual-space";
  }
  // 영상·발표 화면은 자체 음성·자막과 발표 진행이 우선이다.
  if (hasPathPrefix(path, ["/product-tour", "/brand-film", "/about/technology/videos", "/about/technology/deck"])) {
    return "video";
  }
  if (hasPathPrefix(path, ["/admin", "/auth", "/login", "/signup", "/account", "/settings", "/my", "/me"])) return "account";
  return null;
}
