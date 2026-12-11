import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const origin = "https://realtime.toonstudio.cloud";

describe("실시간 서버의 공개 루트와 연결 요청 분리", () => {
  it.each([
    ["http", "GET", "Mozilla/5.0"],
    ["https", "HEAD", "Mozilla/5.0"],
    ["https", "GET", "Googlebot/2.1"],
    ["http", "HEAD", "Google-InspectionTool/1.0"],
  ])("%s 루트의 일반 %s 요청을 홈으로 보낸다 (%s)", async (scheme, method, userAgent) => {
    const response = await SELF.fetch(`${scheme}://realtime.toonstudio.cloud/`, {
      method,
      headers: { "User-Agent": userAgent },
      redirect: "manual",
    });
    expect(response.status).toBe(308);
    expect(response.headers.get("Location")).toBe("https://www.toonstudio.cloud/");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await response.text()).toBe("");
  });

  it.each([
    "/?ticket=invalid",
    "/?%74oken=invalid",
    "/?next=https://example.org/",
    "/v1/rooms/work/room",
    "//example.org/",
  ])("쿼리나 별도 경로를 리디렉션하지 않는다 (%s)", async (path) => {
    const response = await SELF.fetch(origin + path, { redirect: "manual" });
    expect(response.status).toBe(400);
    expect(response.headers.has("Location")).toBe(false);
  });

  it.each([
    ["Upgrade", "websocket", 403],
    ["Upgrade", "h2c", 400],
    ["Connection", "keep-alive, Upgrade", 400],
    ["Sec-WebSocket-Protocol", "test-protocol", 400],
    ["Sec-WebSocket-Key", "invalid", 400],
    ["Authorization", "Bearer invalid", 400],
  ] as const)("연결 또는 인증 헤더를 가진 요청은 기존 검사를 거친다 (%s)", async (name, value, status) => {
    const response = await SELF.fetch(origin, {
      headers: { [name]: value },
      redirect: "manual",
    });
    expect(response.status).toBe(status);
    expect(response.headers.has("Location")).toBe(false);
  });

  it.each(["POST", "PUT", "OPTIONS"])("%s 요청은 다른 호스트로 보내지 않는다", async (method) => {
    const response = await SELF.fetch(origin, { method, redirect: "manual" });
    expect(response.status).toBe(400);
    expect(response.headers.has("Location")).toBe(false);
  });

  it("별도 테스트 호스트는 운영 사이트로 보내지 않는다", async () => {
    const response = await SELF.fetch("https://realtime.test/", { redirect: "manual" });
    expect(response.status).toBe(400);
    expect(response.headers.has("Location")).toBe(false);
  });
});
