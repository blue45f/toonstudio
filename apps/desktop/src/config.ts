/**
 * 데스크톱 셸 공용 설정.
 *
 * Electron 런타임에 의존하지 않는 순수 값과 검증만 둔다. 버전은
 * package.json이 단일 기준이라 여기에 두지 않는다(루트·모바일·데스크톱
 * 버전 일치는 scripts/verify-desktop-release.mjs가 검사한다).
 */

/** 데스크톱 앱 식별자. 모바일 Capacitor appId(cloud.toonstudio.app)와 구분한다. */
export const DESKTOP_APP_ID = "cloud.toonstudio.desktop";

/** 데스크톱 앱 제품명. */
export const DESKTOP_PRODUCT_NAME = "툰스튜디오";

/** 데스크톱 딥링크 스킴. 모바일과 같은 toonstudio://를 쓴다. */
export const DESKTOP_PROTOCOL = "toonstudio";

/** 데스크톱 딥링크 접두사. */
export const DESKTOP_DEEP_LINK_PREFIX = "toonstudio://";

/** 데스크톱 셸이 기본으로 여는 운영 웹 앱. */
export const DESKTOP_WEB_APP_URL = "https://www.toonstudio.cloud";

/** 자동 업데이트 피드(electron-updater generic provider)가 있는 위치. */
export const DESKTOP_UPDATE_FEED_URL =
  "https://www.toonstudio.cloud/desktop/updates/";

/** 데스크톱 창 기본 크기. */
export const DESKTOP_DEFAULT_WINDOW = { width: 1280, height: 800 } as const;

/** 데스크톱 창 최소 크기. */
export const DESKTOP_MIN_WINDOW = { width: 960, height: 600 } as const;

/** 앱 시작 뒤 자동 업데이트 확인까지 기다리는 시간(ms). */
export const DESKTOP_UPDATE_CHECK_DELAY_MS = 10_000;

/**
 * 데스크톱 셸이 열 웹 앱 URL을 검증한다.
 * 기본값은 운영 웹 앱이며, 환경 변수로 바꾸는 경우 https만 허용하고
 * http는 로컬 개발(localhost)만 허용한다.
 */
export function resolveDesktopWebAppUrl(rawValue: string | undefined): string {
  const value = rawValue?.trim() || DESKTOP_WEB_APP_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`데스크톱 웹 앱 URL이 올바르지 않습니다: ${value}`);
  }
  if (url.protocol === "https:") return url.toString();
  if (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return url.toString();
  }
  throw new TypeError(
    `데스크톱 웹 앱 URL은 https(또는 로컬 http)만 허용합니다: ${value}`,
  );
}

/** 주어진 값이 툰스튜디오 데스크톱 딥링크인지 확인한다. */
export function isDesktopDeepLink(rawValue: string): boolean {
  return rawValue.startsWith(DESKTOP_DEEP_LINK_PREFIX);
}
