import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildSpeculationRules,
  buildSpeculationRulesJson,
  CATALOG_PRERENDER_URLS,
  isForbiddenPrerenderPath,
  PUBLIC_DISCOVERY_PREFETCH_URLS,
  resolveAdaptiveSpeculationTier,
  runWhenDocumentActivated,
  STUDIO_PREFETCH_URLS,
} from "./speculation-rules";

// 이 repo의 lib 테스트 환경에는 DOM 전역이 없다 — 모듈이 실제로 만지는 표면
// (HTMLScriptElement.supports, document.head/querySelector/createElement)만 가짜로 둔다.
interface FakeScriptElement {
  type: string;
  textContent: string;
}

function createFakeDocument() {
  const scripts: FakeScriptElement[] = [];
  return {
    scripts,
    head: {
      appendChild: (el: FakeScriptElement) => {
        scripts.push(el);
      },
    },
    querySelector: (selector: string) =>
      selector.includes("speculationrules") ? (scripts[0] ?? null) : null,
    createElement: (): FakeScriptElement => ({ type: "", textContent: "" }),
  };
}

function stubEnvironment(supportsResult: boolean) {
  const fakeDocument = createFakeDocument();
  vi.stubGlobal("document", fakeDocument);
  vi.stubGlobal("HTMLScriptElement", {
    supports: (type: string) => supportsResult && type === "speculationrules",
  });
  return fakeDocument;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildSpeculationRules", () => {
  it("/studio* 는 prefetch 에만 넣고 /catalog/* 만 moderate prerender 에 담는다", () => {
    const rules = buildSpeculationRules(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS);
    expect(rules.prefetch).toEqual([
      {
        source: "document",
        where: {
          and: [
            { href_matches: ["/studio", "/studio/*"] },
            { not: { selector_matches: "[data-no-speculate]" } },
          ],
        },
        eagerness: "moderate",
      },
    ]);
    expect(rules.prerender).toEqual([
      {
        source: "document",
        where: {
          and: [
            { href_matches: "/catalog/*" },
            { not: { selector_matches: "[data-no-speculate]" } },
          ],
        },
        eagerness: "moderate",
      },
    ]);
    expect(JSON.parse(buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS))).toEqual(rules);
  });

  it("외부 URL·중복·프로토콜 상대 경로는 버리고 /studio 는 prerender 에서 제외한다", () => {
    const rules = buildSpeculationRules(
      [
        "/studio",
        "/studio",
        "https://example.com/studio",
        "//example.com/studio",
        "studio",
      ],
      ["/studio", "/studio/*", "/catalog/titles"],
    );
    expect(rules.prefetch?.[0]).toEqual({
      source: "document",
      where: {
        and: [
          { href_matches: "/studio" },
          { not: { selector_matches: "[data-no-speculate]" } },
        ],
      },
      eagerness: "moderate",
    });
    expect(rules.prerender).toEqual([
      { source: "list", urls: ["/catalog/titles"], eagerness: "moderate" },
    ]);
  });

  it("isForbiddenPrerenderPath는 쿼리·프래그먼트·대소문자가 섞인 금지 경로도 프리렌더에서 차단한다", () => {
    for (const forbidden of [
      "/studio?room=1",
      "/auth?next=/",
      "/ADMIN#ops",
      "/api?v=1",
      "/DRAW-APP?mode=1",
      "/studio*extra",
      "/Studio/work-1?tab=layers",
    ]) {
      expect(isForbiddenPrerenderPath(forbidden), forbidden).toBe(true);
    }
    expect(isForbiddenPrerenderPath("/catalog/*")).toBe(false);
    expect(isForbiddenPrerenderPath("/catalog/titles?page=2")).toBe(false);

    const rules = buildSpeculationRules(
      [],
      ["/studio?room=1", "/auth?next=/", "/ADMIN#ops", "/api?v=1", "/catalog/titles"],
    );
    expect(rules.prerender).toEqual([
      { source: "list", urls: ["/catalog/titles"], eagerness: "moderate" },
    ]);
  });
});

describe("installSpeculationRules", () => {
  it("지원 환경 + 켜짐이면 스크립트를 한 번만 주입한다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    const mod = await import("./speculation-rules");
    const installed = mod.installSpeculationRules({
      urls: ["/studio"],
      prerenderUrls: ["/catalog/*"],
      isEnabled: () => true,
    });
    expect(installed).toBe(true);
    expect(fakeDocument.scripts).toHaveLength(1);
    expect(fakeDocument.scripts[0].type).toBe("speculationrules");
    const parsed = JSON.parse(fakeDocument.scripts[0].textContent);
    expect(parsed.prefetch[0].where.and[0].href_matches).toEqual("/studio");
    expect(parsed.prerender[0].where.and[0].href_matches).toEqual("/catalog/*");
    expect(
      mod.installSpeculationRules({ urls: ["/studio"], isEnabled: () => true }),
    ).toBe(false);
  });

  it("설정이 꺼져 있으면 주입하지 않는다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    const mod = await import("./speculation-rules");
    expect(
      mod.installSpeculationRules({ urls: ["/studio"], isEnabled: () => false }),
    ).toBe(false);
    expect(fakeDocument.scripts).toHaveLength(0);
  });

  it("미지원 환경에서는 조용히 주입하지 않는다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(false);
    const mod = await import("./speculation-rules");
    expect(
      mod.installSpeculationRules({ urls: ["/studio"], isEnabled: () => true }),
    ).toBe(false);
    expect(fakeDocument.scripts).toHaveLength(0);
  });

  it("대상 URL이 비면 주입하지 않는다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    const mod = await import("./speculation-rules");
    expect(
      mod.installSpeculationRules({ urls: ["https://example.com"], isEnabled: () => true }),
    ).toBe(false);
    expect(fakeDocument.scripts).toHaveLength(0);
  });

  it("saveData 또는 2g/slow-2g 환경에서는 Speculation Rules 스크립트 주입을 건너뛴다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    const mod = await import("./speculation-rules");

    expect(
      mod.installSpeculationRules({
        urls: STUDIO_PREFETCH_URLS,
        prerenderUrls: CATALOG_PRERENDER_URLS,
        isEnabled: () => true,
        env: { saveData: true, effectiveType: "4g", deviceMemoryGb: 8 },
      }),
    ).toBe(false);
    expect(
      mod.installSpeculationRules({
        urls: STUDIO_PREFETCH_URLS,
        prerenderUrls: CATALOG_PRERENDER_URLS,
        isEnabled: () => true,
        env: { effectiveType: "2g", deviceMemoryGb: 8 },
      }),
    ).toBe(false);
    expect(fakeDocument.scripts).toHaveLength(0);
  });

  it("저메모리(<4GB) 또는 3g 환경에서는 무거운 prerender를 생략하고 경량 prefetch만 주입한다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    const mod = await import("./speculation-rules");

    expect(
      mod.installSpeculationRules({
        urls: PUBLIC_DISCOVERY_PREFETCH_URLS,
        prerenderUrls: CATALOG_PRERENDER_URLS,
        isEnabled: () => true,
        env: { effectiveType: "4g", deviceMemoryGb: 2 },
      }),
    ).toBe(true);
    expect(fakeDocument.scripts).toHaveLength(1);
    const parsed = JSON.parse(fakeDocument.scripts[0]!.textContent);
    expect(parsed.prefetch).toBeDefined();
    expect(parsed.prerender).toBeUndefined();
  });

  it("env 생략 시 navigator.connection과 deviceMemory를 안전하게 읽어 등급을 결정한다", async () => {
    vi.resetModules();
    const fakeDocument = stubEnvironment(true);
    vi.stubGlobal("navigator", {
      connection: { saveData: false, effectiveType: "3g" },
      deviceMemory: 8,
    });
    const mod = await import("./speculation-rules");

    expect(
      mod.installSpeculationRules({
        urls: STUDIO_PREFETCH_URLS,
        prerenderUrls: CATALOG_PRERENDER_URLS,
        isEnabled: () => true,
      }),
    ).toBe(true);
    const parsed = JSON.parse(fakeDocument.scripts[0]!.textContent);
    expect(parsed.prefetch).toHaveLength(1);
    expect(parsed.prerender).toBeUndefined();
  });
});

describe("resolveAdaptiveSpeculationTier & PUBLIC_DISCOVERY_PREFETCH_URLS", () => {
  it("하드웨어 메모리와 네트워크 상태에 따라 full / prefetch-only / disabled를 정확히 분류한다", () => {
    expect(resolveAdaptiveSpeculationTier({ saveData: true, effectiveType: "4g", deviceMemoryGb: 16 })).toBe("disabled");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "slow-2g", deviceMemoryGb: 8 })).toBe("disabled");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "2g", deviceMemoryGb: 8 })).toBe("disabled");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "3g", deviceMemoryGb: 8 })).toBe("prefetch-only");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "4g", deviceMemoryGb: 2 })).toBe("prefetch-only");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "4g", deviceMemoryGb: 3.5 })).toBe("prefetch-only");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "4g", deviceMemoryGb: 4 })).toBe("full");
    expect(resolveAdaptiveSpeculationTier({ effectiveType: "4g", deviceMemoryGb: 8 })).toBe("full");
    expect(resolveAdaptiveSpeculationTier({ deviceMemoryGb: Number.NaN })).toBe("full");
    expect(resolveAdaptiveSpeculationTier({})).toBe("full");
  });

  it("PUBLIC_DISCOVERY_PREFETCH_URLS에 공개 탐색 및 스튜디오 경로를 포함하고 기존 상수를 유지한다", () => {
    expect(PUBLIC_DISCOVERY_PREFETCH_URLS).toEqual([
      "/studio",
      "/studio/*",
      "/discover",
      "/explore",
      "/title/*",
    ]);
    expect(STUDIO_PREFETCH_URLS).toEqual(["/studio", "/studio/*"]);
    expect(CATALOG_PRERENDER_URLS).toEqual(["/catalog/*"]);
  });
});

describe("프리렌더 활성화 경계", () => {
  function fakeDocument(prerendering: boolean | undefined) {
    const listeners: Array<{ type: string; listener: () => void; once: boolean }> = [];
    const doc = {
      prerendering,
      addEventListener: (type: string, listener: () => void, options?: { once?: boolean }) => {
        listeners.push({ type, listener, once: options?.once === true });
      },
    };
    return { doc: doc as unknown as Document, listeners };
  }

  it("프리렌더가 아니면 곧바로 동기로 실행한다", () => {
    const task = vi.fn();
    runWhenDocumentActivated(task, fakeDocument(false).doc);
    runWhenDocumentActivated(task, fakeDocument(undefined).doc);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("프리렌더 중이면 prerenderingchange 한 번에만 실행한다", () => {
    const task = vi.fn();
    const { doc, listeners } = fakeDocument(true);
    runWhenDocumentActivated(task, doc);
    expect(task).not.toHaveBeenCalled();
    expect(listeners).toEqual([expect.objectContaining({ type: "prerenderingchange", once: true })]);
    listeners[0]!.listener();
    expect(task).toHaveBeenCalledOnce();
  });

  it("CSP 가 규칙을 허용하는 동안 앱 부팅은 활성화 경계 뒤에 있다", () => {
    // CSP 가 규칙 해시를 허용하면 Chromium 이 /studio 를 숨은 채 실행한다. 이때 앱이 그대로 부팅하면
    // 페이지뷰가 집계되고 로컬 SQLite 소유 잠금을 숨은 문서가 쥔다(2026-10-23 감사).
    const policy = JSON.parse(
      readFileSync(new URL("../../../../../config/http-response-headers.json", import.meta.url), "utf8"),
    ) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const csp = policy.headers
      .find((rule) => rule.source === "/(.*)")
      ?.headers.find((header) => header.key === "Content-Security-Policy")?.value ?? "";
    const scriptSrc = csp
      .split(";")
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith("script-src ")) ?? "";
    const main = readFileSync(new URL("../../app/main.tsx", import.meta.url), "utf8");
    const idleStartup = readFileSync(new URL("../../app/idle-startup-tasks.ts", import.meta.url), "utf8");
    const hashOf = (json: string) => `'sha256-${createHash("sha256").update(json).digest("base64")}'`;

    const fullStudioRules = buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, CATALOG_PRERENDER_URLS);
    const prefetchOnlyStudioRules = buildSpeculationRulesJson(STUDIO_PREFETCH_URLS, []);

    expect(scriptSrc).toContain(hashOf(fullStudioRules));
    expect(scriptSrc).toContain(hashOf(prefetchOnlyStudioRules));
    expect(idleStartup).toContain("urls: STUDIO_PREFETCH_URLS,");
    expect(idleStartup).toContain("prerenderUrls: CATALOG_PRERENDER_URLS,");
    expect(main).toContain('import("./idle-startup-tasks")');
    expect(main).toContain("runWhenDocumentActivated(bootApplication);");
    const bootStart = main.indexOf("function bootApplication(): void {");
    expect(bootStart).toBeGreaterThan(-1);
    expect(main.indexOf("createRoot(")).toBeGreaterThan(bootStart);
    expect(main.indexOf("installStaticCatalog();")).toBeGreaterThan(bootStart);
  });
});
