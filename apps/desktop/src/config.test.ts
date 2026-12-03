import { describe, expect, it } from "vitest";

import {
  DESKTOP_APP_ID,
  DESKTOP_DEEP_LINK_PREFIX,
  DESKTOP_PROTOCOL,
  DESKTOP_UPDATE_FEED_URL,
  DESKTOP_WEB_APP_URL,
  isDesktopDeepLink,
  resolveDesktopWebAppUrl,
} from "./config.js";

describe("데스크톱 셸 설정", () => {
  it("앱 식별자와 딥링크 스킴이 모바일과 구분된다", () => {
    expect(DESKTOP_APP_ID).toBe("cloud.toonstudio.desktop");
    expect(DESKTOP_PROTOCOL).toBe("toonstudio");
    expect(DESKTOP_DEEP_LINK_PREFIX).toBe("toonstudio://");
  });

  it("기본 웹 앱 URL과 업데이트 피드 URL이 운영 도메인을 가리킨다", () => {
    expect(DESKTOP_WEB_APP_URL).toBe("https://www.toonstudio.cloud");
    expect(DESKTOP_UPDATE_FEED_URL).toBe(
      "https://www.toonstudio.cloud/desktop/updates/",
    );
  });

  it("값이 없으면 운영 웹 앱 URL을 쓴다", () => {
    expect(resolveDesktopWebAppUrl(undefined)).toBe(
      "https://www.toonstudio.cloud/",
    );
    expect(resolveDesktopWebAppUrl("  ")).toBe(
      "https://www.toonstudio.cloud/",
    );
  });

  it("https URL은 그대로 쓰고 로컬 http만 허용한다", () => {
    expect(resolveDesktopWebAppUrl("https://toonstudio.cloud/studio")).toBe(
      "https://toonstudio.cloud/studio",
    );
    expect(resolveDesktopWebAppUrl("http://localhost:5173")).toBe(
      "http://localhost:5173/",
    );
    expect(resolveDesktopWebAppUrl("http://127.0.0.1:5173/studio")).toBe(
      "http://127.0.0.1:5173/studio",
    );
  });

  it("https가 아닌 외부 URL과 잘못된 URL을 거부한다", () => {
    expect(() =>
      resolveDesktopWebAppUrl("http://example.com"),
    ).toThrowError(/https/);
    expect(() => resolveDesktopWebAppUrl("file:///etc/passwd")).toThrowError(
      /https/,
    );
    expect(() => resolveDesktopWebAppUrl("://잘못된-url")).toThrowError(
      /올바르지 않습니다/,
    );
  });

  it("toonstudio:// 딥링크만 골라낸다", () => {
    expect(isDesktopDeepLink("toonstudio://open?work=abc")).toBe(true);
    expect(isDesktopDeepLink("https://www.toonstudio.cloud")).toBe(false);
    expect(isDesktopDeepLink("toonstudio:open")).toBe(false);
  });
});
