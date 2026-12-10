// 촬영용 브라우저 문맥: 테마·언어·베타 안내 확인을 미리 넣고, 서비스 상태 확인 응답을 정상 고정값으로 돌려준다.
// 서비스 워커는 막는다(page.route 가 요청을 볼 수 있게, 캐시된 옛 화면이 찍히지 않게).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const require = createRequire(join(repoRoot, "package.json"));

export const BETA_NOTICE_KEY = "toonstudio-studio-beta-notice-acknowledged";
export const BETA_NOTICE_VALUE = "2026-09-24-data-and-policy-v1";

/** 서비스 상태 확인 응답 고정값(모든 기능 정상). checkedAt 은 촬영 시각으로 바꾼다. */
export function serviceHealthFixture() {
  const fixture = JSON.parse(readFileSync(join(here, "..", "fixtures", "service-health.json"), "utf8"));
  return { ...fixture, checkedAt: new Date().toISOString() };
}

export async function launchCaptureBrowser() {
  const { chromium } = require("playwright");
  return chromium.launch({ headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
}

/** variant: { theme: "ink"|"paper", lang: "ko"|"en" } */
export async function openCaptureContext(browser, variant, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    colorScheme: variant.theme === "paper" ? "light" : "dark",
    locale: variant.lang === "en" ? "en-US" : "ko-KR",
    reducedMotion: "no-preference",
    serviceWorkers: "block",
  });
  // 처음 한 번만 넣는다(뒤에 언어를 바꿔 다시 여는 측정이 덮이지 않게).
  await context.addInitScript(({ theme, lang, betaKey, betaValue }) => {
    try {
      if (localStorage.getItem("__footage_capture_init") === "1") return;
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: theme === "paper" ? "light" : "dark" }, version: 0 }));
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang }, version: 0 }));
      localStorage.setItem(betaKey, betaValue);
      localStorage.setItem("__footage_capture_init", "1");
    } catch { /* 저장소가 막혀도 촬영은 이어 간다(DOM 점검이 잡는다). */ }
  }, { theme: variant.theme, lang: variant.lang, betaKey: BETA_NOTICE_KEY, betaValue: BETA_NOTICE_VALUE });
  const health = serviceHealthFixture();
  const fulfillHealth = (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(health) });
  await context.route(/\/health\/capabilities(\?|$)/u, fulfillHealth);
  await context.route(/\/health\/(ready|live)(\?|$)/u, (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{\"status\":\"ok\"}" }));
  return context;
}

/** 화면에 찍히면 안 되는 것: 서비스 상태 칩·알림(토스트)·베타 안내. 보이는 잎 노드 글자로 센다. */
export async function forbiddenOverlayCount(page) {
  return page.evaluate(() => {
    const visible = (node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
    };
    const leaves = [...document.querySelectorAll("body *")].filter((node) => node.childElementCount === 0 && visible(node));
    const textOf = (pattern) => leaves.filter((node) => pattern.test(node.textContent ?? "")).length;
    const toasts = [...document.querySelectorAll("[data-sonner-toast],[role='alert'],[role='status'][data-toast]")].filter(visible).length;
    return {
      serviceChip: textOf(/온라인 기능|Online features|서비스 상태|Service status/u),
      betaNotice: textOf(/베타|Beta notice|beta/u),
      toasts,
    };
  });
}
