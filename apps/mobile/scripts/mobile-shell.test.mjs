import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { test, onTestFinished } = process.env.VITEST ? await import("vitest") : await import("node:test");
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const mobileRoot = fileURLToPath(new URL("../", import.meta.url));
const production = "https://www.toonstudio.cloud/studio";
const staging = "https://staging.example.test/studio/workbench";
const local = "https://local.example.test:4443/studio";

function loadConfig(override) {
  const env = { ...process.env };
  delete env.TOONSTUDIO_MOBILE_SERVER_URL;
  if (override !== undefined) env.TOONSTUDIO_MOBILE_SERVER_URL = override;
  return spawnSync(process.execPath, ["--input-type=module", "-e", `
    import config from "./capacitor.config.ts";
    process.stdout.write(JSON.stringify(config));
  `], { cwd: mobileRoot, encoding: "utf8", env });
}

function getConfig(override) {
  const result = loadConfig(override);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("Capacitor 브리지와 플러그인은 같은 네이티브 메이저 버전에 고정한다", () => {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(join(mobileRoot, "package.json"), "utf8"));
  const core = dependencies["@capacitor/core"];
  assert.match(core, /^\d+\.\d+\.\d+$/u);
  assert.equal(dependencies["@capacitor/android"], core);
  assert.equal(dependencies["@capacitor/ios"], core);
  assert.equal(devDependencies["@capacitor/cli"], core);
  for (const [name, version] of Object.entries(dependencies)) {
    if (!name.startsWith("@capacitor/")) continue;
    assert.match(version, /^\d+\.\d+\.\d+$/u, name);
    assert.equal(version.split(".")[0], core.split(".")[0], name);
  }
});

test("기본 빌드는 운영 주소를 사용하고 스테이징과 로컬 빌드는 지정한 호스트만 허용한다", () => {
  for (const [override, url, hosts] of [
    [undefined, production, ["www.toonstudio.cloud", "toonstudio.cloud"]],
    [` ${staging} `, staging, ["staging.example.test"]],
    [local, local, ["local.example.test"]],
  ]) {
    const config = getConfig(override);
    assert.equal(config.server.url, url);
    assert.deepEqual(config.server.allowNavigation, hosts);
    assert.equal(config.server.errorPath, "offline.html");
    assert.equal(config.server.cleartext, false);
    assert.equal(config.android.allowMixedContent, false);
  }
});

test("잘못된 주소와 민감한 설정은 운영 주소 대신 빌드 실패로 처리한다", () => {
  for (const invalid of [
    "  ",
    "staging.example.test/studio",
    "https:example.test/studio",
    "http://local.example.test/studio",
    "https://localhost/offline.html",
    "https://www.toonstudio.cloud:4443/studio",
    "https://staged-secret@example.test/studio",
    "https://example.test/studio?secret=staged-secret",
    "https://example.test/studio#staged-secret",
  ]) {
    const result = loadConfig(invalid);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /TOONSTUDIO_MOBILE_SERVER_URL/);
    assert.doesNotMatch(result.stderr, /staged-secret/);
  }
});

function shellRuntime({ url, page, rejectNavigation = false, inlineScript, online = true }) {
  const elements = new Map();
  const windowEvents = new Map();
  const navigations = [];
  const timers = new Map();
  let nextTimer = 0;

  function getElement(selector) {
    if (!elements.has(selector)) {
      const attributes = new Map();
      const events = new Map();
      elements.set(selector, {
        hidden: ["#actions", "#recovery"].includes(selector),
        textContent: "",
        getAttribute: (name) => attributes.get(name),
        setAttribute: (name, value) => attributes.set(name, value),
        removeAttribute: (name) => attributes.delete(name),
        addEventListener: (name, listener) => events.set(name, listener),
        click: () => events.get("click")?.(),
      });
    }
    return elements.get(selector);
  }

  const context = {
    URL,
    document: { querySelector: getElement },
    navigator: { onLine: online },
    window: {
      toonStudioMobileServerUrl: url,
      location: {
        replace(destination) {
          if (rejectNavigation) throw new Error("WebView blocked navigation");
          navigations.push(destination);
        },
      },
      setTimeout(callback) {
        timers.set(++nextTimer, callback);
        return nextTimer;
      },
      clearTimeout: (timer) => timers.delete(timer),
      addEventListener: (name, listener) => windowEvents.set(name, listener),
    },
  };
  if (inlineScript) {
    runInNewContext(inlineScript, context);
  } else {
    for (const filename of ["server.js", `${page}.js`]) {
      runInNewContext(readFileSync(join(mobileRoot, "shell", filename), "utf8"), context, { filename });
    }
  }

  return {
    getElement,
    navigations,
    expireTimers: () => [...timers.values()].forEach((callback) => callback()),
    dispatchWindow: (name) => windowEvents.get(name)?.(),
  };
}

test("네이티브 동기화가 두 플랫폼에 네트워크 의존이 없는 셸을 생성하고 오래된 번들을 거부한다", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "toonstudio-mobile-test-"));
  const cleanup = () => rmSync(cwd, { recursive: true, force: true });
  if (typeof t?.after === "function") {
    t.after(cleanup);
  } else if (typeof onTestFinished === "function") {
    onTestFinished(cleanup);
  }
  cpSync(join(mobileRoot, "shell"), join(cwd, "shell"), { recursive: true });
  const packScript = join(mobileRoot, "scripts/package-shell-config.mjs");

  for (const [platform, relative] of [
    ["android", "android/app/src/main/assets"],
    ["ios", "ios/App/App"],
  ]) {
    const native = join(cwd, relative);
    mkdirSync(join(native, "public"), { recursive: true });
    const capacitorConfigPath = join(native, "capacitor.config.json");
    const config = getConfig(staging);
    writeFileSync(capacitorConfigPath, JSON.stringify(config));

    function options(expected) {
      return {
        cwd, encoding: "utf8",
        env: { ...process.env, CAPACITOR_PLATFORM_NAME: platform, CAPACITOR_CONFIG: JSON.stringify(expected) },
      };
    }
    execFileSync(process.execPath, [packScript], options(config));
    execFileSync(process.execPath, [packScript, "--verify"], options(config));

    for (const page of ["index.html", "offline.html"]) {
      const html = readFileSync(join(native, "public", page), "utf8");
      assert.doesNotMatch(html, /www\.toonstudio\.cloud|<script src=|<link rel="stylesheet"/);
      assert.ok(html.includes('media="(prefers-color-scheme: dark)" content="#0c1016"'));
      assert.ok(html.includes('name="theme-color" content="#fbf9f5"'));
      assert.ok(html.includes('class="skeleton-stage" aria-hidden="true"'));
      assert.ok(html.includes("prefers-reduced-motion: reduce"));
      assert.ok(html.includes("forced-colors: active"));
      assert.doesNotMatch(html, /<image\b|<use\b|<foreignObject\b|<svg[^>]*onload=/iu);
      assert.match(html, /navigate-to https:\/\/staging\.example\.test/);
      assert.match(html, /base-uri 'none'/);
      assert.match(html, /object-src 'none'/);
      assert.match(html, /<button id="retry"[^>]* aria-describedby="status">/);
      assert.match(html, /<noscript><p>[^<]*앱을 다시 실행해 주세요[.]<\/p><\/noscript>/u);
      assert.match(html, /src="data:image\/png;base64,/);
      for (const tag of ["script", "style"]) {
        const content = html.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))[1];
        const hash = createHash("sha256").update(content).digest("base64");
        assert.ok(html.includes(`${tag}-src 'sha256-${hash}'`));
        if (tag === "script") {
          const runtime = shellRuntime({ inlineScript: content });
          if (page === "offline.html") {
            assert.equal(runtime.getElement("#open-studio").getAttribute("href"), staging);
            runtime.getElement("#retry").click();
          }
          assert.deepEqual(runtime.navigations, [staging]);
        }
      }
    }

    const nextConfig = getConfig(local);
    const staleConfig = spawnSync(process.execPath, [packScript, "--verify"], options(nextConfig));
    assert.notEqual(staleConfig.status, 0);
    writeFileSync(capacitorConfigPath, JSON.stringify(nextConfig));
    const staleShell = spawnSync(process.execPath, [packScript, "--verify"], options(nextConfig));
    assert.notEqual(staleShell.status, 0);
  }
});

test("실패 화면에 머무르면 재시도 버튼의 포커스를 유지하고 재활성화한다", () => {
  const runtime = shellRuntime({ url: local, page: "offline" });
  const button = runtime.getElement("#retry");
  const status = runtime.getElement("#status");
  assert.equal(runtime.getElement("#actions").hidden, false);
  button.click();
  button.click();
  assert.deepEqual(runtime.navigations, [local]);
  assert.equal(button.getAttribute("aria-disabled"), "true");
  assert.equal(button.disabled, undefined);
  assert.match(status.textContent, /다시 연결하는 중/);
  runtime.expireTimers();
  assert.equal(button.getAttribute("aria-disabled"), undefined);
  assert.match(status.textContent, /다시 시도/);
  runtime.dispatchWindow("online");
  assert.match(status.textContent, /연결이 감지됐어요/);
  button.click();
  runtime.dispatchWindow("offline");
  assert.equal(button.getAttribute("aria-disabled"), undefined);
  assert.match(status.textContent, /끊겼어요/);
  assert.deepEqual(runtime.navigations, [local, local]);
});

test("실패한 시작과 잘못된 구성에서는 사용자에게 복구 경로를 표시한다", () => {
  const blocked = shellRuntime({ url: staging, page: "offline", rejectNavigation: true });
  blocked.getElement("#retry").click();
  assert.equal(blocked.getElement("#retry").getAttribute("aria-disabled"), undefined);
  assert.match(blocked.getElement("#status").textContent, /시작하지 못했어요/);

  const stalled = shellRuntime({ url: staging, page: "launch" });
  assert.deepEqual(stalled.navigations, [staging]);
  stalled.expireTimers();
  assert.equal(stalled.getElement("[data-mobile-skeleton]").hidden, true);
  assert.equal(stalled.getElement("#recovery").hidden, false);
  stalled.getElement("#retry").click();
  assert.deepEqual(stalled.navigations, [staging, staging]);
  assert.match(stalled.getElement("#title").textContent, /연결 중/);
  assert.equal(stalled.getElement("#recovery").hidden, false);
  assert.equal(stalled.getElement("#retry").getAttribute("aria-disabled"), "true");

  for (const page of ["launch", "offline"]) {
    const missing = shellRuntime({ url: "javascript:alert(1)", page });
    assert.deepEqual(missing.navigations, []);
    assert.match(missing.getElement("#status").textContent, /연결 설정/);
    if (page === "offline") {
      assert.equal(missing.getElement("#actions").hidden, true);
      assert.equal(missing.getElement("#open-studio").getAttribute("href"), undefined);
    }
  }
});

test("앱 시작 도중 연결이 끊기면 즉시 재시도를 열고 복구 뒤 추가 이동은 사용자가 결정한다", () => {
  const runtime = shellRuntime({ url: staging, page: "launch" });
  const status = runtime.getElement("#status");
  const button = runtime.getElement("#retry");
  runtime.dispatchWindow("offline");
  assert.equal(runtime.getElement("#recovery").hidden, false);
  assert.equal(button.getAttribute("aria-disabled"), undefined);
  assert.match(status.textContent, /연결이 끊겼어요/);
  runtime.expireTimers();
  assert.match(status.textContent, /연결이 끊겼어요/);
  runtime.dispatchWindow("online");
  assert.match(status.textContent, /연결이 감지됐어요/);
  assert.deepEqual(runtime.navigations, [staging]);
  button.click();
  assert.deepEqual(runtime.navigations, [staging, staging]);
});

test("네이티브 오류 화면은 새로 열린 시점에 감지한 연결 상태를 설명한다", () => {
  const offline = shellRuntime({ url: local, page: "offline", online: false });
  assert.match(offline.getElement("#status").textContent, /연결이 감지되지 않아요/);
  assert.equal(offline.getElement("#actions").hidden, false);
  const online = shellRuntime({ url: local, page: "offline" });
  assert.match(online.getElement("#status").textContent, /스튜디오 응답을 확인하지 못했어요/);
});
