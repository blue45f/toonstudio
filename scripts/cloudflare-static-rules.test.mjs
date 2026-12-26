import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildSpeculationRulesJson,
  CATALOG_PRERENDER_URLS,
  STUDIO_PREFETCH_URLS,
} from "../apps/web/src/shared/lib/speculation-rules.ts";

import {
  ALLOWED_SPECULATION_RULES_JSONS,
  renderCloudflareHeaders,
  renderCloudflareWorkerSecurityPolicy,
  STUDIO_PREFETCH_ONLY_SPECULATION_RULES_JSON,
  STUDIO_SPECULATION_RULES_JSON,
  verifyCloudflareStaticRules,
  withInlineScriptHashes,
} from "./cloudflare-static-rules.mjs";

function scriptHash(source) {
  return `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
}

/** apps/web/index.html JSON-LD 블록의 인라인 해시 (생성기와 같은 방식으로 계산). */
function jsonLdHash() {
  const html = readFileSync("apps/web/index.html", "utf8");
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/u);
  if (!block) throw new Error("apps/web/index.html JSON-LD data block is missing");
  return scriptHash(block[1]);
}

describe("Cloudflare static response rules", () => {
  it("maps provider-neutral wildcard sources without changing header values", () => {
    const output = renderCloudflareHeaders({
      headers: [
        {
          source: "/(.*)",
          headers: [{ key: "X-Test", value: "root" }],
        },
        {
          source: "/assets/(.*)",
          headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
        },
      ],
    });

    expect(output).toContain("\n/*\n  X-Test: root\n");
    expect(output).toContain(
      "\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",
    );
  });

  it("does not apply the long audio cache lifetime to the mutable OST catalogue", () => {
    const policy = JSON.parse(readFileSync("config/http-response-headers.json", "utf8"));
    const broadAudio = policy.headers.find((rule) => rule.source === "/audio/(.*)");
    expect(broadAudio.headers.some((header) => header.key === "Cache-Control")).toBe(false);
    const catalogue = policy.headers.find((rule) => rule.source === "/audio/playlist.json");
    expect(catalogue.headers).toContainEqual({ key: "Cache-Control", value: "no-store" });
    expect(catalogue.headers).toContainEqual({ key: "CDN-Cache-Control", value: "no-store" });
  });

  it("projects the canonical CSP into the edge worker without touching other headers", () => {
    const source = `export const COMMON_SECURITY_HEADERS = {\n  "Content-Security-Policy": "old",\n  "X-Test": "kept",\n};\n`;
    const output = renderCloudflareWorkerSecurityPolicy(source, {
      headers: [
        {
          source: "/(.*)",
          headers: [
            { key: "Content-Security-Policy", value: "default-src 'self'; object-src 'none'" },
          ],
        },
      ],
    });

    expect(output).toContain(
      `"Content-Security-Policy": "default-src 'self'; object-src 'none'",`,
    );
    expect(output).toContain(`"X-Test": "kept"`);
  });

  it("전역 script-src에 JSON-LD와 /studio 프리렌더 해시만 한 번씩 허용한다", () => {
    const policy = JSON.parse(readFileSync("config/http-response-headers.json", "utf8"));
    const injected = withInlineScriptHashes(policy);
    expect(injected).toEqual(policy);
    const csp = injected.headers
      .find((rule) => rule.source === "/(.*)").headers
      .find((header) => header.key === "Content-Security-Policy").value;
    expect(csp).toContain(`script-src 'self'`);
    expect(csp).toContain(jsonLdHash());
    expect(csp).not.toContain("'unsafe-eval'");
    const scriptSrc = csp.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("script-src "));
    const expectedHashes = [
      jsonLdHash(),
      scriptHash(buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS)),
      scriptHash(buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, [])),
    ].sort();
    expect(scriptSrc.split(/\s+/u).filter((token) => token.startsWith("'sha")).sort())
      .toEqual(expectedHashes);
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    // 낡은 해시를 제거해도 새 해시를 자동으로 승인하지 않는다.
    const stale = withInlineScriptHashes({
      headers: [{
        source: "/(.*)",
        headers: [{
          key: "Content-Security-Policy",
          value: "default-src 'self'; script-src 'self' 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='",
        }],
      }],
    });
    const staleCsp = stale.headers[0].headers[0].value;
    expect(staleCsp).not.toContain("'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='");
    // 주입은 하지 않는다 — 낡은 해시만 걷어내므로 남은 sha256 토큰이 없어야 한다.
    expect(staleCsp).not.toContain("'sha256-");
  });

  it.each([
    ["이전 JSON-LD", (ld, rules) => [ld, ...rules], true],
    ["프리렌더 누락", (ld, rules) => [ld, ...rules.slice(1)], false],
    ["해시 중복", (ld, rules) => [ld, ...rules, ld], false],
    ["미승인 해시 추가", (ld, rules) => [ld, ...rules, "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='"], false],
  ])("두 출력이 일치해도 원본 오류를 감지한다 (%s)", (_name, tokens, changedHtml) => {
    const root = mkdtempSync(join(tmpdir(), "toonstudio-csp-"));
    try {
      for (const dir of ["apps/web/public", "config", "deploy/cloudflare-static/src"]) {
        mkdirSync(join(root, dir), { recursive: true });
      }
      const html = readFileSync("apps/web/index.html", "utf8");
      const tag = '<script type="application/ld+json">';
      writeFileSync(join(root, "apps/web/index.html"), changedHtml ? html.replace(tag, tag + " ") : html);
      const rules = ALLOWED_SPECULATION_RULES_JSONS.map((json) => scriptHash(json));
      const value = `default-src 'self'; script-src 'self' ${tokens(jsonLdHash(), rules).join(" ")}`;
      const header = { key: "Content-Security-Policy", value };
      const policy = { version: 1, headers: [{ source: "/(.*)", headers: [header] }] };
      writeFileSync(join(root, "config/http-response-headers.json"), JSON.stringify(policy));
      // 이전 생성기가 낡은 해시를 거른 뒤 양쪽에 똑같이 기록했던 상태를 재현한다.
      const filtered = withInlineScriptHashes(policy, root);
      const headers = join(root, "apps/web/public/_headers");
      const worker = join(root, "deploy/cloudflare-static/src/index.ts");
      writeFileSync(headers, renderCloudflareHeaders(filtered));
      writeFileSync(worker, renderCloudflareWorkerSecurityPolicy('"Content-Security-Policy": "",', filtered));
      expect(verifyCloudflareStaticRules(root)).toEqual([
        expect.stringContaining("config/http-response-headers.json"),
      ]);

      // 쓰기 모드에서도 오류를 먼저 보고하고 기존 파일은 보존한다.
      writeFileSync(headers, "static");
      writeFileSync(worker, '"Content-Security-Policy": "edge",');
      const run = spawnSync(process.execPath, [resolve("scripts/cloudflare-static-rules.mjs")], {
        cwd: root,
        encoding: "utf8",
      });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("script-src");
      expect(readFileSync(headers, "utf8")).toBe("static");
      expect(readFileSync(worker, "utf8")).toBe('"Content-Security-Policy": "edge",');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps static and edge response policy artifacts synchronized", () => {
    expect(verifyCloudflareStaticRules()).toEqual([]);
    const headers = readFileSync("apps/web/public/_headers", "utf8");
    expect(headers).toContain("Content-Security-Policy:");
    expect(headers).toContain(
      "/studio/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: credentialless\n  X-Robots-Tag: noindex, nofollow, noarchive",
    );
    expect(headers).toContain(
      "/search\n  X-Robots-Tag: noindex, follow",
    );
    expect(headers).toContain(
      "/admin/*\n  X-Robots-Tag: noindex, nofollow, noarchive",
    );
    expect(headers).toContain(
      "/auth/*\n  X-Robots-Tag: noindex, nofollow, noarchive",
    );
    expect(headers).toContain(
      "/messages\n  X-Robots-Tag: noindex, nofollow, noarchive",
    );
  });

  it("allows the injected /studio* prefetch and /catalog/* prerender rule by its hash in every generated policy", () => {
    // 앱이 넣는 규칙 문자열과 생성기의 문자열이 한 글자라도 다르면 CSP 해시가 맞지 않아 규칙이 조용히 막힌다.
    expect(STUDIO_SPECULATION_RULES_JSON).toBe(
      buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS),
    );
    expect(STUDIO_PREFETCH_ONLY_SPECULATION_RULES_JSON).toBe(
      buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, []),
    );
    const parsedRule = JSON.parse(STUDIO_SPECULATION_RULES_JSON);
    expect(JSON.stringify(parsedRule.prerender ?? [])).not.toContain("/studio");
    const policy = withInlineScriptHashes(JSON.parse(readFileSync("config/http-response-headers.json", "utf8")));
    const rendered = renderCloudflareHeaders(policy);
    const headersFile = readFileSync("apps/web/public/_headers", "utf8");
    const workerFile = readFileSync("deploy/cloudflare-static/src/index.ts", "utf8");
    for (const json of ALLOWED_SPECULATION_RULES_JSONS) {
      const hash = scriptHash(json);
      expect(rendered).toContain(hash);
      expect(headersFile).toContain(hash);
      expect(workerFile).toContain(hash);
    }
    // 해시가 있으면 'inline-speculation-rules' 키워드는 무시되므로 키워드에 기대지 않는다.
    expect(rendered).not.toContain("'inline-speculation-rules'");
  });

  it("detaches a header that a narrower rule re-sets so Cloudflare does not join the values", () => {
    // Cloudflare _headers 는 겹치는 규칙의 같은 헤더를 쉼표로 이어 붙인다. 좁은 규칙은 '! 이름' 으로 먼저 뗀다.
    const rendered = renderCloudflareHeaders({
      headers: [
        { source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
        {
          source: "/assets/catalog/manifest.json",
          headers: [
            { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
            { key: "CDN-Cache-Control", value: "no-cache" },
          ],
        },
        { source: "/vrm/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=60" }] },
      ],
    });
    expect(rendered).toContain(
      "/assets/catalog/manifest.json\n  ! Cache-Control\n  Cache-Control: public, max-age=0, must-revalidate\n  CDN-Cache-Control: no-cache",
    );
    expect(rendered).toContain("/assets/*\n  Cache-Control: public, max-age=31536000, immutable");
    expect(rendered).toContain("/vrm/*\n  Cache-Control: public, max-age=60");
    expect(rendered.match(/! Cache-Control/gu)).toHaveLength(1);
  });

  it("does not cache the stable Vite release metadata or manifest at the browser or CDN", () => {
    // A stale manifest must not outlive the HTML and SW from its Worker version.
    const headers = readFileSync("apps/web/public/_headers", "utf8");
    for (const sidecar of ["/.vite/build-meta.json", "/.vite/manifest.json"]) {
      expect(headers).toContain(`${sidecar}\n  Cache-Control: no-store\n  CDN-Cache-Control: no-store\n`);
    }
    const hashedAssetsRule = headers.split("\n\n").find((rule) => rule.startsWith("/assets/*\n"));
    expect(hashedAssetsRule).toContain("Cache-Control: public, max-age=31536000, immutable");
  });

  it("에셋 목록은 매번 재검증하고 버전이 붙은 글꼴만 장기 캐시로 덮어쓴다", () => {
    const rules = readFileSync("apps/web/public/_headers", "utf8").trim().split(/\r?\n\r?\n/u);
    const overrides = rules.filter((rule) => /^ {2}! /mu.test(rule));
    const manifests = [
      "/assets/3d/environments/bundle-v1/theme-packs.json",
      "/assets/*/manifest.json",
      "/assets/*-manifest.json",
    ];
    const fonts = ["/fonts/pretendard/v1.3.9/*", "/fonts/nanum-myeongjo/v31/*", "/fonts/space-grotesk/v22/*"];
    // 제거 지시와 대체 헤더를 경로별로 대조해 누락·중복·예상치 못한 규칙도 검사한다.
    expect(overrides.map((block) => block.replaceAll("\r", "")).sort()).toEqual([
      ...manifests.map((source) =>
        `${source}\n  ! Cache-Control\n  Cache-Control: public, max-age=0, must-revalidate\n  CDN-Cache-Control: no-cache`),
      ...fonts.map((source) =>
        `${source}\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable`),
    ].sort());
  });
});
