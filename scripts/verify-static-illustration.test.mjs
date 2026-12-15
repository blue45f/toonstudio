import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

import { verifyStaticCspContract } from "./verify-static-illustration.mjs";

const ROOT = new URL("../", import.meta.url);

function rootCspHeader(responsePolicy) {
  const root = responsePolicy.headers?.find(({ source }) => source === "/(.*)");
  const header = root?.headers?.find(({ key }) => key === "Content-Security-Policy");
  if (!header) throw new Error("Provider-neutral root Content-Security-Policy is missing.");
  return header;
}

function fixture() {
  return {
    html: readFileSync(fileURLToPath(new URL("apps/web/index.html", ROOT)), "utf8"),
    responsePolicy: JSON.parse(
      readFileSync(fileURLToPath(new URL("config/http-response-headers.json", ROOT)), "utf8"),
    ),
    bootstrapCompatSource: readFileSync(
      fileURLToPath(new URL("apps/web/public/bootstrap-compat.js", ROOT)),
      "utf8",
    ),
  };
}

function createCompatDom({ rootPresent = false, moduleSupported = true } = {}) { // NOSONAR javascript:S3776
  let root = rootPresent ? createRoot() : null;
  const listeners = [];
  let createdElementCount = 0;

  function createNode(tagName) {
    const node = {
      tagName: tagName.toUpperCase(),
      style: { cssText: "" },
      textContent: "",
      children: [],
      appendChild(child) {
        this.children.push(child);
        return child;
      },
    };
    if (moduleSupported && node.tagName === "SCRIPT") node.noModule = false;
    return node;
  }

  function createRoot() {
    const node = createNode("div");
    Object.defineProperty(node, "firstChild", {
      get() {
        return this.children[0] ?? null;
      },
    });
    node.removeChild = function removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      return child;
    };
    return node;
  }

  const document = {
    createElement(tagName) {
      createdElementCount += 1;
      return createNode(tagName);
    },
    getElementById(id) {
      return id === "root" ? root : null;
    },
    addEventListener(type, listener) {
      listeners.push({ type, listener });
    },
    removeEventListener(type, listener) {
      const index = listeners.findIndex(
        (entry) => entry.type === type && entry.listener === listener,
      );
      if (index >= 0) listeners.splice(index, 1);
    },
  };

  return {
    document,
    dispatch(type) {
      for (const entry of listeners.slice()) {
        if (entry.type === type) entry.listener();
      }
    },
    getCreatedElementCount() {
      return createdElementCount;
    },
    getListenerCount(type) {
      return listeners.filter((entry) => entry.type === type).length;
    },
    getRoot() {
      return root;
    },
    installRoot() {
      root = createRoot();
      return root;
    },
  };
}

function compatSandbox(dom, { supported = false, zodConfig } = {}) {
  const sandbox = {
    document: dom.document,
    Promise: supported ? Promise : undefined,
    Symbol: supported ? Symbol : undefined,
    WebAssembly: supported ? WebAssembly : undefined,
    fetch: supported ? function fetch() {} : undefined,
  };
  if (zodConfig !== undefined) sandbox.__zod_globalConfig = zodConfig;
  sandbox.window = sandbox;
  return sandbox;
}

function renderedText(root) {
  return root.children
    .flatMap((node) => [node.textContent, ...node.children.map((child) => child.textContent)])
    .join(" ");
}

describe("provider-neutral CSP build contract", () => {
  it("accepts the repository HTML and exact production network allowlist", () => {
    expect(verifyStaticCspContract(fixture())).toMatchObject({
      inlineScriptCount: 1,
    });
  });

  it("Groq는 HTTPS 음성 전사 경로 하나만 허용한다", () => {
    const current = fixture();
    const endpoint = "https://api.groq.com/openai/v1/audio/transcriptions";
    for (const next of ["", "https://api.groq.com", "https://*.groq.com", endpoint + " https://api.groq.com/openai/v1/chat/completions"]) {
      const changed = structuredClone(current.responsePolicy);
      const header = rootCspHeader(changed);
      header.value = header.value.replace(endpoint, next);
      expect(() => verifyStaticCspContract({ ...current, responsePolicy: changed })).toThrow("Groq 음성 전사");
    }
  });

  it("Groq와 비슷한 호스트나 경로 안의 도메인 문자열은 전사 주소를 대체할 수 없다", () => {
    const current = fixture();
    const endpoint = "https://api.groq.com/openai/v1/audio/transcriptions";
    for (const source of [
      "https://api.groq.com.example.test/openai/v1/audio/transcriptions",
      "https://notgroq.com/openai/v1/audio/transcriptions",
      "https://example.test/groq.com/openai/v1/audio/transcriptions",
      "https://example.test/?next=https://api.groq.com/openai/v1/audio/transcriptions",
      "https://api.groq.com@example.test/openai/v1/audio/transcriptions",
      "https://user@api.groq.com/openai/v1/audio/transcriptions",
      "https://api.groq.com:8443/openai/v1/audio/transcriptions",
      "http://api.groq.com/openai/v1/audio/transcriptions",
      `${endpoint} https://console.groq.com`,
      `${endpoint} https://api.groq.com.`,
      `${endpoint} api.groq.com`,
    ]) {
      const changed = structuredClone(current.responsePolicy);
      rootCspHeader(changed).value = rootCspHeader(changed).value.replace(endpoint, source);
      expect(() => verifyStaticCspContract({ ...current, responsePolicy: changed }), source)
        .toThrow("Groq 음성 전사");
    }
  });

  it("해석할 수 없는 호스트나 와일드카드 포트로 Groq 범위를 넓힐 수 없다", () => {
    const current = fixture();
    const endpoint = "https://api.groq.com/openai/v1/audio/transcriptions";
    const changed = structuredClone(current.responsePolicy);
    const header = rootCspHeader(changed);
    header.value = header.value.replace(endpoint, `${endpoint} https://api.groq.com:*`);
    expect(() => verifyStaticCspContract({ ...current, responsePolicy: changed }))
      .toThrow("해석할 수 없는 호스트 주소");
  });

  it("다른 호스트의 경로 문자열은 Groq 호스트 개수에 포함하지 않는다", () => {
    const current = fixture();
    const header = rootCspHeader(current.responsePolicy);
    header.value = header.value.replace("connect-src ", "connect-src https://example.test/groq.com ");
    expect(verifyStaticCspContract(current)).toMatchObject({ inlineScriptCount: 1 });
  });

  it("requires each exact OpenRouter region origin without wildcards or extra endpoints", () => {
    const current = fixture();
    for (const mutate of [
      (value) => value.replace("https://openrouter.ai ", ""),
      (value) => value.replace("https://eu.openrouter.ai ", ""),
      (value) => value.replace("https://us.openrouter.ai ", ""),
      (value) => value.replace("https://eu.openrouter.ai", "https://*.openrouter.ai"),
      (value) => value.replace("https://eu.openrouter.ai", "https://eu.openrouter.ai https://other.openrouter.ai"),
    ]) {
      const changed = JSON.parse(JSON.stringify(current.responsePolicy));
      const cspHeader = rootCspHeader(changed);
      cspHeader.value = mutate(cspHeader.value);
      expect(cspHeader.value).not.toBe(rootCspHeader(current.responsePolicy).value);
      expect(() => verifyStaticCspContract({ ...current, responsePolicy: changed }))
        .toThrow("OpenRouter origin은 global/europe/us 3개");
    }
  });

  it("preconfigures Zod jitless before the module graph without discarding config", () => {
    const current = fixture();
    const dom = createCompatDom();
    const originalConfig = { customError: "keep-me" };
    const sandbox = compatSandbox(dom, {
      supported: true,
      zodConfig: originalConfig,
    });

    runInNewContext(current.bootstrapCompatSource, sandbox);

    expect(sandbox.__zod_globalConfig).toBe(originalConfig);
    expect(sandbox.__zod_globalConfig).toEqual({
      customError: "keep-me",
      jitless: true,
    });
    expect(current.html.indexOf('src="/bootstrap-compat.js"'))
      .toBeLessThan(current.html.indexOf('type="module"'));
  });

  it("renders the unsupported-browser message after head-time DOMContentLoaded", () => {
    const current = fixture();
    const dom = createCompatDom();
    const sandbox = compatSandbox(dom);

    runInNewContext(current.bootstrapCompatSource, sandbox);

    expect(dom.getRoot()).toBeNull();
    expect(dom.getListenerCount("DOMContentLoaded")).toBe(1);

    const root = dom.installRoot();
    dom.dispatch("DOMContentLoaded");

    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
    expect(root.children).toHaveLength(1);
    expect(renderedText(root)).toContain("브라우저 업데이트가 필요합니다");
    expect(renderedText(root)).toContain("최신 웹 표준을 지원하지 않아");
  });

  it("renders immediately when the unsupported-browser root already exists", () => {
    const current = fixture();
    const dom = createCompatDom({ rootPresent: true });

    runInNewContext(current.bootstrapCompatSource, compatSandbox(dom));

    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
    expect(dom.getRoot().children).toHaveLength(1);
    expect(renderedText(dom.getRoot())).toContain("브라우저 업데이트가 필요합니다");
  });

  it("does not render or install a listener in supported browsers", () => {
    const current = fixture();
    const dom = createCompatDom({ rootPresent: true });

    runInNewContext(
      current.bootstrapCompatSource,
      compatSandbox(dom, { supported: true }),
    );

    expect(dom.getRoot().children).toHaveLength(0);
    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
    expect(dom.getCreatedElementCount()).toBe(1);
  });

  it("renders the fallback when APIs exist but module scripts are unsupported", () => {
    const current = fixture();
    const dom = createCompatDom({ rootPresent: true, moduleSupported: false });

    runInNewContext(
      current.bootstrapCompatSource,
      compatSandbox(dom, { supported: true }),
    );

    expect(renderedText(dom.getRoot())).toContain("브라우저 업데이트가 필요합니다");
    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
  });

  it("renders the fallback when module scripts exist but WebAssembly is unavailable", () => {
    const current = fixture();
    const dom = createCompatDom({ rootPresent: true });
    const sandbox = compatSandbox(dom, { supported: true });
    sandbox.WebAssembly = undefined;

    runInNewContext(current.bootstrapCompatSource, sandbox);

    expect(renderedText(dom.getRoot())).toContain("브라우저 업데이트가 필요합니다");
    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
  });

  it("installs and renders the unsupported-browser fallback only once", () => {
    const current = fixture();
    const dom = createCompatDom();
    const sandbox = compatSandbox(dom);

    runInNewContext(current.bootstrapCompatSource, sandbox);
    runInNewContext(current.bootstrapCompatSource, sandbox);

    expect(dom.getListenerCount("DOMContentLoaded")).toBe(1);
    const root = dom.installRoot();
    dom.dispatch("DOMContentLoaded");
    const renderedPanel = root.children[0];
    const createdElementCount = dom.getCreatedElementCount();

    dom.dispatch("DOMContentLoaded");
    runInNewContext(current.bootstrapCompatSource, sandbox);

    expect(dom.getListenerCount("DOMContentLoaded")).toBe(0);
    expect(root.children).toEqual([renderedPanel]);
    // Re-execution performs one fresh module-support probe but must not rebuild
    // the visible fallback panel.
    expect(dom.getCreatedElementCount()).toBe(createdElementCount + 1);
  });

  it("rejects executable inline script and unrestricted connection schemes", () => {
    const current = fixture();
    expect(() => verifyStaticCspContract({
      ...current,
      html: current.html.replace(
        "</body>",
        "<script>globalThis.compromised = true</script></body>",
      ),
    })).toThrow("Executable inline script");

    const broadened = JSON.parse(JSON.stringify(current.responsePolicy));
    const cspHeader = rootCspHeader(broadened);
    cspHeader.value = cspHeader.value.replace(
      "connect-src 'self'",
      "connect-src 'self' https:",
    );
    expect(() => verifyStaticCspContract({
      html: current.html,
      responsePolicy: broadened,
      bootstrapCompatSource: current.bootstrapCompatSource,
    })).toThrow("unrestricted network scheme");
  });

  it.each([
    '<SCRIPT>globalThis.compromised = true</SCRIPT>',
    '<ScRiPt>globalThis.compromised = true</sCrIpT>',
    '<script>globalThis.compromised = true</script >',
    '<script data-src="/not-a-source.js">globalThis.compromised = true</script>',
    '<script data-note="src=not-a-source">globalThis.compromised = true</script>',
  ])("rejects executable inline HTML regardless of tag spelling or unrelated attributes: %s", (script) => {
    const parsed = JSDOM.fragment(script).querySelector("script");
    expect(parsed).not.toBeNull();
    expect(parsed.hasAttribute("src")).toBe(false);
    expect(parsed.textContent).toBe("globalThis.compromised = true");
    const current = fixture();
    expect(() => verifyStaticCspContract({
      ...current,
      html: current.html.replace("</body>", `${script}</body>`),
    })).toThrow("Executable inline script");
  });

  it("accepts case-insensitive HTML tag and attribute names while retaining the exact JSON-LD hash", () => {
    const current = fixture();
    const html = current.html
      .replaceAll("<script", "<SCRIPT")
      .replaceAll("</script>", "</SCRIPT >")
      .replaceAll(" src=", " SRC = ")
      .replaceAll(" type=", " TYPE = ");
    expect(verifyStaticCspContract({ ...current, html })).toMatchObject({
      inlineScriptCount: 1,
    });
    expect(() => verifyStaticCspContract({
      ...current,
      html: html.replace('"@context": "https://schema.org"', '"@context": "https://example.invalid"'),
    })).toThrow("Inline JSON-LD hash is absent");
  });

  it("distinguishes external src from src-like attributes without treating commented scripts as executable", () => {
    const current = fixture();
    const html = current.html.replace("</body>", [
      '<script SRC = "/external.js" data-note="> in a quoted value"></script>',
      '<!-- <script>not executable</script> -->',
      "</body>",
    ].join("\n"));
    expect(verifyStaticCspContract({ ...current, html })).toMatchObject({
      inlineScriptCount: 1,
    });
  });

  it("hashes original JSON-LD bytes even when a data string contains HTML comment syntax", () => {
    const current = fixture();
    const content = '{"name":"<!-- literal data -->"}';
    const script = `<script type="application/ld+json">${content}</script>`;
    expect(JSDOM.fragment(script).querySelector("script").textContent).toBe(content);
    const cspHeader = rootCspHeader(current.responsePolicy);
    const hash = createHash("sha256").update(content).digest("base64");
    cspHeader.value = cspHeader.value.replace("script-src ", `script-src 'sha256-${hash}' `);
    expect(verifyStaticCspContract({
      ...current,
      html: current.html.replace("</head>", `${script}</head>`),
    })).toMatchObject({ inlineScriptCount: 2 });
  });

  it.each(["https", "wss"].flatMap((scheme) => [
    `${scheme}://not-realtime.toonstudio.cloud`,
    `${scheme}://realtime.toonstudio.cloud.attacker.invalid`,
    `${scheme}://realtime.toonstudio.cloud@attacker.invalid`,
    `${scheme}://attacker.invalid/realtime.toonstudio.cloud`,
    `${scheme}://attacker.invalid/?origin=${scheme}://realtime.toonstudio.cloud`,
    `${scheme}://realtime.toonstudio.cloud/path`,
    `${scheme}://*.toonstudio.cloud`,
  ]))("requires each complete realtime origin token and rejects %s", (replacement) => {
    const current = fixture();
    const scheme = new URL(replacement).protocol;
    const cspHeader = rootCspHeader(current.responsePolicy);
    cspHeader.value = cspHeader.value.replace(
      `${scheme}//realtime.toonstudio.cloud`,
      replacement,
    );
    expect(() => verifyStaticCspContract(current)).toThrow("exact production realtime origins are missing");
  });

  it("requires the Blob fetch boundary used by verified Studio 3D asset textures", () => {
    const current = fixture();
    for (const replacement of [
      "connect-src 'self'",
      "connect-src 'self' blob: blob:",
    ]) {
      const changed = JSON.parse(JSON.stringify(current.responsePolicy));
      const cspHeader = rootCspHeader(changed);
      cspHeader.value = cspHeader.value.replace(
        "connect-src 'self' blob:",
        replacement,
      );
      expect(() => verifyStaticCspContract({
        html: current.html,
        responsePolicy: changed,
        bootstrapCompatSource: current.bootstrapCompatSource,
      }), replacement).toThrow("exactly one blob: source");
    }
  });

  it("pins Cloudflare Web Analytics to exact script and beacon origins", () => {
    const current = fixture();
    expect(() => verifyStaticCspContract(current)).not.toThrow();

    const mutations = [
      [
        "https://static.cloudflareinsights.com",
        "https://static.cloudflareinsights.com.attacker.invalid",
        "exact Cloudflare Web Analytics script origin",
      ],
      [
        "https://cloudflareinsights.com",
        "https://cloudflareinsights.com.attacker.invalid",
        "exact Cloudflare Web Analytics beacon origin",
      ],
    ];
    for (const [source, replacement, expectedError] of mutations) {
      const changed = JSON.parse(JSON.stringify(current.responsePolicy));
      const cspHeader = rootCspHeader(changed);
      cspHeader.value = cspHeader.value.replace(source, replacement);
      expect(() => verifyStaticCspContract({
        html: current.html,
        responsePolicy: changed,
        bootstrapCompatSource: current.bootstrapCompatSource,
      }), source).toThrow(expectedError);
    }
  });

  it("rejects JavaScript eval permission without confusing wasm-unsafe-eval", () => {
    const current = fixture();
    expect(() => verifyStaticCspContract(current)).not.toThrow();

    const broadened = JSON.parse(JSON.stringify(current.responsePolicy));
    const cspHeader = rootCspHeader(broadened);
    cspHeader.value = cspHeader.value.replace(
      "'wasm-unsafe-eval'",
      "'wasm-unsafe-eval' 'unsafe-eval'",
    );
    expect(() => verifyStaticCspContract({
      html: current.html,
      responsePolicy: broadened,
      bootstrapCompatSource: current.bootstrapCompatSource,
    })).toThrow("script-src must not contain unsafe-eval");
  });

  it("rejects a missing, late, asynchronous, commented, or disabled Zod CSP bootstrap", () => {
    const current = fixture();
    expect(() => verifyStaticCspContract({
      ...current,
      bootstrapCompatSource: current.bootstrapCompatSource.replace(
        "zodConfig.jitless = true;",
        "zodConfig.jitless = false;",
      ),
    })).toThrow("preserve the Zod config object and enable jitless");

    expect(() => verifyStaticCspContract({
      ...current,
      html: current.html.replace(
        '<script src="/bootstrap-compat.js"></script>',
        "",
      ),
    })).toThrow("one parser-blocking classic head script");

    expect(() => verifyStaticCspContract({
      ...current,
      html: current.html
        .replace('<script src="/bootstrap-compat.js"></script>', "")
        .replace(
          "</body>",
          '<script src="/bootstrap-compat.js"></script></body>',
        ),
    })).toThrow("one parser-blocking classic head script");

    for (const replacement of [
      '<script async src="/bootstrap-compat.js"></script>',
      '<script defer src="/bootstrap-compat.js"></script>',
      '<script type="module" src="/bootstrap-compat.js"></script>',
      '<!-- <script src="/bootstrap-compat.js"></script> -->',
    ]) {
      expect(() => verifyStaticCspContract({
        ...current,
        html: current.html.replace(
          '<script src="/bootstrap-compat.js"></script>',
          replacement,
        ),
      }), replacement).toThrow("one parser-blocking classic head script");
    }

    expect(() => verifyStaticCspContract({
      ...current,
      bootstrapCompatSource:
        "/* window.__zod_globalConfig; fake.jitless = true; */",
    })).toThrow("preserve the Zod config object and enable jitless");
  });

  it("keeps the untranspiled compatibility bootstrap inside the ES5 subset", () => {
    const current = fixture();
    const withTrailingCallComma = current.bootstrapCompatSource.replace(
      'state.readyListener,\n        false\n      );',
      'state.readyListener,\n        false,\n      );',
    );
    expect(withTrailingCallComma).not.toBe(current.bootstrapCompatSource);
    expect(() => verifyStaticCspContract({
      ...current,
      bootstrapCompatSource: withTrailingCallComma,
    })).toThrow("ES5-compatible (trailing function-call comma)");
  });

  it("requires the exact Blob Worker CSP boundary", () => {
    const current = fixture();
    for (const mutate of [
      (value) => value.replace("worker-src 'self' blob:;", "worker-src 'self';"),
      (value) => value.replace("worker-src 'self' blob:;", ""),
      (value) => value.replace("worker-src 'self' blob:;", "worker-src 'self' blob: *;"),
      (value) => value.replace("worker-src 'self' blob:;", "worker-src 'self' blob: data:;"),
    ]) {
      const changed = JSON.parse(JSON.stringify(current.responsePolicy));
      const cspHeader = rootCspHeader(changed);
      cspHeader.value = mutate(cspHeader.value);
      expect(() => verifyStaticCspContract({
        html: current.html,
        responsePolicy: changed,
        bootstrapCompatSource: current.bootstrapCompatSource,
      })).toThrow("worker-src must be exactly 'self' blob:");
    }
  });

  it("rejects a wildcard or a second Supabase tenant origin", () => {
    const current = fixture();
    const broadened = JSON.parse(JSON.stringify(current.responsePolicy));
    const cspHeader = rootCspHeader(broadened);
    cspHeader.value = cspHeader.value.replace(
      "https://ybsgfhofuvkhywbpytnl.supabase.co",
      "https://*.supabase.co",
    );
    expect(() => verifyStaticCspContract({
      html: current.html,
      responsePolicy: broadened,
      bootstrapCompatSource: current.bootstrapCompatSource,
    })).toThrow("exact production Supabase origin");

    const secondTenant = JSON.parse(JSON.stringify(current.responsePolicy));
    const secondCsp = rootCspHeader(secondTenant);
    secondCsp.value = secondCsp.value.replace(
      "https://ybsgfhofuvkhywbpytnl.supabase.co",
      "https://ybsgfhofuvkhywbpytnl.supabase.co https://attacker.supabase.co",
    );
    expect(() => verifyStaticCspContract({
      html: current.html,
      responsePolicy: secondTenant,
      bootstrapCompatSource: current.bootstrapCompatSource,
    })).toThrow("exact production Supabase origin");
  });
});
