import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox } from "playwright";
import { prepareCloudflareStaticAssets } from "./prepare-cloudflare-static-assets.mts";

// 같은 규칙의 중복 헤더는 Cloudflare가 쉼표로 합친다. 실제 배포 준비 결과만 사용한다.
function rootPolicy(headers) {
  const root = headers.replaceAll("\r\n", "\n").split("\n/*\n")[1]?.split("\n\n")[0];
  assert.ok(root);
  const policies = [...root.matchAll(/^ {2}Content-Security-Policy: (.+)$/gmu)];
  assert.ok(policies.length);
  return policies.map((match) => match[1]).join(", ");
}

export function allowedHttpsTargets(policy) {
  const connect = policy.split(";").find((part) => part.trim().startsWith("connect-src "));
  assert.ok(connect, "connect-src 지시문이 없습니다.");
  const targets = connect.split(/\s+/u).filter((token) => token.startsWith("https://"))
    .map((token) => new URL(token.replace("*.", "probe.")));
  for (const origin of ["https://api.artic.edu", "https://probe.tosspayments.com"]) {
    assert.ok(targets.some((target) => target.origin === origin
      && target.pathname === "/" && target.search === "" && target.hash === ""
      && target.username === "" && target.password === ""),
    `connect-src에 정확한 HTTPS origin ${origin}이 필요합니다.`);
  }
  return targets.map((target) => target.href);
}

async function policies() {
  const original = readFileSync(new URL("../apps/web/public/_headers", import.meta.url), "utf8");
  const dist = mkdtempSync(join(tmpdir(), "cloudflare-connect-src-"));
  try {
    const path = join(dist, "_headers");
    writeFileSync(path, original);
    await prepareCloudflareStaticAssets(dist);
    return [rootPolicy(original), rootPolicy(readFileSync(path, "utf8"))];
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
}

// 요청이 실패했다는 이유만으로 CSP 차단으로 분류하지 않는다.
async function probe(page, target, tunnels) {
  tunnels.clear();
  const result = await page.evaluate(async (url) => {
    let timer;
    const controller = new AbortController();
    const blocked = new Promise((resolve) => {
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective !== "connect-src" || event.disposition !== "enforce") return;
        // 두 정책의 위반 이벤트가 연달아 올 수 있다. 스킴만 공개하는 브라우저도 있다.
        if (event.blockedURI.includes("://") && new URL(event.blockedURI).host !== new URL(url).host) return;
        resolve("blocked");
      }, { signal: controller.signal });
    });
    try {
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("연결 판정 시간 초과 " + url)), 5000);
      });
      const request = url.startsWith("ws")
        ? new Promise((_, reject) => { new WebSocket(url).onerror = reject; })
        : fetch(url).then((response) => response.text());
      // Firefox는 일부 업그레이드 요청과 WebSocket을 프록시로 전달한다.
      const observed = request.catch(async () => await window.reachedProxy(url) ? "network" : blocked);
      return await Promise.race([blocked, observed, deadline]);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }, target);
  const url = new URL(target);
  const host = url.hostname + ":" + (url.port || "443");
  if (tunnels.has(host)) {
    assert.equal(result, "network", target);
    return url.protocol.startsWith("ws") ? "wss" : "https";
  }
  assert.notEqual(result, "network", target + " 연결 실패 원인 불명");
  return result;
}

async function check(browser, policy, origin, tunnels, control, allowedHttps) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    // HTML과 fetch 응답만 대체한다. WebSocket 생성자는 브라우저의 구현을 그대로 쓴다.
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === origin) return route.fulfill({
        contentType: "text/html", body: "<!doctype html><title>CSP</title>",
        headers: { "Content-Security-Policy": policy },
      });
      return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: new URL(url).protocol.slice(0, -1) });
    });
    await page.exposeFunction("reachedProxy", (target) => {
      const url = new URL(target);
      return tunnels.has(url.hostname + ":" + (url.port || "443"));
    });
    await page.goto(origin);
    assert.equal(page.url(), origin);
    const results = {};
    const insecure = "http://api.artic.edu/";
    const cases = control ? [[insecure, ["blocked"]]] : [
      ...allowedHttps.map((target) => [target, ["https"]]),
      [origin + "api", [new URL(origin).protocol.slice(0, -1), "https"]],
      ["https://tosspayments.com/", ["blocked"]],
      ["https://api.artic.edu.example.test/", ["blocked"]],
      ["https://sub.api.artic.edu/", ["blocked"]],
      ["https://fake-tosspayments.com/", ["blocked"]],
      ["https://unknown.example.test/", ["blocked"]],
      ["https://api.artic.edu:8443/", ["blocked"]],
      ["https://api.groq.com/openai/v1/audio/transcriptions?lang=ko", ["https"]],
      ["https://api.groq.com/openai/v1/audio/transcriptions/extra", ["blocked"]],
      ["https://api.groq.com/openai/v1/chat/completions", ["blocked"]],
      ["wss://realtime.toonstudio.cloud/", ["wss"]],
      ["wss://toonspectrum-realtime.toonspectrum-realtime.workers.dev/", ["wss"]],
      ["wss://api.artic.edu/", ["blocked"]],
      ["wss://realtime.toonstudio.cloud:8443/", ["blocked"]],
      ["ws://realtime.toonstudio.cloud/", ["blocked", "wss"]],
      [insecure, ["blocked", "https"]],
    ];
    if (!control) {
      results.blob = await page.evaluate(async () => {
        const url = URL.createObjectURL(new Blob(["ok"]));
        try {
          return await (await fetch(url)).text();
        } finally {
          URL.revokeObjectURL(url);
        }
      });
      assert.equal(results.blob, "ok");
    }
    for (const [target, expected] of cases) {
      const actual = await probe(page, target, tunnels);
      assert.ok(expected.includes(actual), origin + " → " + target + " 결과 " + actual);
      results[target] = actual;
    }
    return results;
  } finally {
    await page.close();
  }
}

async function main() {
  const [source, prepared] = await policies();
  const allowedHttps = allowedHttpsTargets(source);
  // 실서비스로 연결하지 않는다. CONNECT에 도달했는지만 기록하고 터널은 열지 않는다.
  const tunnels = new Set();
  const proxy = createServer((_, response) => response.writeHead(403).end());
  proxy.on("connect", (request, socket) => {
    tunnels.add(request.url);
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  try {
    const engine = process.argv.includes("--firefox") ? firefox : chromium;
    const browser = await engine.launch({ proxy: { server: "http://127.0.0.1:" + proxy.address().port } });
    try {
      for (const mode of ["https", "http", "control"]) {
        const control = mode === "control";
        const origin = (mode === "https" ? "https" : "http") + "://site.example.test/";
        // 메모리 대조군에서만 업그레이드를 제거해 스킴 생략 자체의 영향을 분리한다.
        const variant = (policy) => control ? policy.replaceAll("; upgrade-insecure-requests", "") : policy;
        const before = await check(browser, variant(source), origin, tunnels, control, allowedHttps);
        const after = await check(browser, variant(prepared), origin, tunnels, control, allowedHttps);
        assert.deepEqual(after, before, mode + " 문서의 연결 허용 범위가 달라졌습니다.");
        console.log(engine.name(), browser.version(), mode, Object.keys(after).length,
          "건 일치, HTTP 입력 결과", after["http://api.artic.edu/"]);
      }
    } finally {
      await browser.close();
    }
  } finally {
    proxy.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
