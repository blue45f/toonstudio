import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

const RESPONSE_POLICY_URL = new URL(
  "../../../../config/http-response-headers.json",
  import.meta.url,
);
const INDEX_HTML_URL = new URL("../../../../apps/web/index.html", import.meta.url);

type Header = Readonly<{ key: string; value: string }>;
type ResponsePolicy = Readonly<{
  headers?: readonly Readonly<{ source: string; headers: readonly Header[] }>[];
}>;

function rootHeaders(): readonly Header[] {
  const config = JSON.parse(
    readFileSync(fileURLToPath(RESPONSE_POLICY_URL), "utf8"),
  ) as ResponsePolicy;
  return config.headers?.find((entry) => entry.source === "/(.*)")?.headers ?? [];
}

function headerValue(key: string): string | undefined {
  return rootHeaders().find((header) => header.key === key)?.value;
}

function directive(csp: string, name: string): string {
  return csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part === name || part.startsWith(`${name} `)) ?? "";
}

function inlineJsonLdHash(): string {
  const html = readFileSync(fileURLToPath(INDEX_HTML_URL), "utf8");
  const content = new JSDOM(html).window.document
    .querySelector('script[type="application/ld+json"]')?.textContent;
  if (!content) throw new Error("index.html JSON-LD data block is missing");
  return `'sha256-${createHash("sha256").update(content).digest("base64")}'`;
}

describe("provider-neutral static security headers", () => {
  it("ships a Studio-aware CSP without reopening active content", () => {
    const csp = headerValue("Content-Security-Policy");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("https://accounts.google.com");
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");

    const scripts = directive(csp ?? "", "script-src");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).toContain(inlineJsonLdHash());

    const styles = directive(csp ?? "", "style-src");
    expect(styles).toContain("https://accounts.google.com");

    const connections = directive(csp ?? "", "connect-src");
    const connectionTokens = connections.split(/\s+/);
    expect(connectionTokens).toContain("blob:");
    expect(connectionTokens.filter((token) => token === "blob:")).toHaveLength(1);
    expect(connectionTokens).not.toContain("https:");
    expect(connectionTokens).not.toContain("wss:");
    expect(connections).toContain("https://www.googleapis.com");
    expect(connections).toContain("https://graph.microsoft.com");
    expect(connections).toContain("https://api.unsplash.com");
    expect(connections).toContain("https://api.openai.com");
    // Claude(BYOK)는 브라우저가 사용자 키로 공식 API를 직접 호출한다(SDK 사전요청 CORS 확인됨).
    expect(connections).toContain("https://api.anthropic.com");
    // Gemini(BYOK)도 브라우저가 사용자 키로 공식 API를 직접 호출할 수 있도록 허용한다.
    expect(connections).toContain("https://generativelanguage.googleapis.com");
    expect(connections).not.toContain("supabase.co");
    // Pretendard CSS ships a sourceMappingURL on jsDelivr; DevTools fetches it via connect-src.
    expect(connections).toContain("https://cdn.jsdelivr.net");
    expect(connections).toContain(
      "wss://toonspectrum-realtime.toonspectrum-realtime.workers.dev",
    );
    expect(connections).toContain("wss://realtime.toonstudio.cloud");
  });

  it("keeps executable bootstraps external and hashes the only inline data block", () => {
    const html = readFileSync(fileURLToPath(INDEX_HTML_URL), "utf8");
    const inlineScripts = new JSDOM(html).window.document
      .querySelectorAll("script:not([src])");

    expect(inlineScripts).toHaveLength(1);
    expect(inlineScripts[0]?.getAttribute("type")).toBe("application/ld+json");
    expect(html).toContain('<script src="/bootstrap-theme.js"></script>');
    expect(html).toContain('<script src="/bootstrap-compat.js"></script>');
  });

  it("실제 영상 생성과 개인 클라우드의 요청·원본 다운로드 호스트를 함께 허용한다", () => {
    const tokens = directive(headerValue("Content-Security-Policy") ?? "", "connect-src").split(/\s+/u);
    // 생성 POST만 열고 결과 다운로드를 막는 부분 연결을 방지한다.
    for (const target of ["https://queue.fal.run", "https://fal.media", "https://*.fal.media", "https://storage.googleapis.com"]) {
      expect(tokens).toContain(target);
    }
    // 계정 식별·파일 목록·원본 스트림/세션 업로드는 서로 다른 공급자 호스트를 사용한다.
    for (const target of ["https://openidconnect.googleapis.com", "https://www.googleapis.com", "https://api.dropboxapi.com", "https://content.dropboxapi.com", "https://graph.microsoft.com"]) {
      expect(tokens).toContain(target);
    }
    for (const host of ["1drv.com", "storage.live.com", "onedrive.live.com", "sharepoint.com", "sharepoint-df.com"]) {
      expect(tokens).toContain(`https://${host}`); expect(tokens).toContain(`https://*.${host}`);
    }
    expect(tokens).not.toContain("https:"); expect(tokens).not.toContain("*");
  });

  it("합성본에 담을 웹 글꼴을 읽을 수 있게, 이미 스타일과 글꼴로 허용한 두 서버에만 연결한다", () => {
    const csp = headerValue("Content-Security-Policy") ?? "";
    expect(directive(csp, "style-src")).toContain("https://fonts.googleapis.com");
    expect(directive(csp, "font-src")).toContain("https://fonts.gstatic.com");
    const connections = directive(csp, "connect-src").split(/\s+/u);
    expect(connections).toContain("https://fonts.googleapis.com");
    expect(connections).toContain("https://fonts.gstatic.com");
  });

  it("permits same-origin framing only", () => {
    expect(headerValue("X-Frame-Options")).toBe("SAMEORIGIN");
  });
});
