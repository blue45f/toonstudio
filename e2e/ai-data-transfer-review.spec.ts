import { AI_TRANSMISSION_POLICY_VERSION } from "@toonstudio/contracts/studio-ai-transmission-policy";

import { encryptUserAiVault } from "../apps/web/src/shared/ai/user-ai-crypto";
import { DEFAULT_USER_AI_ROUTING, EMPTY_AI_CONFIGURATION, EMPTY_AI_CONNECTION, USER_AI_VAULT_KEY } from "../apps/web/src/shared/ai/user-ai-types";

import { expect, test } from "./fixtures/non-studio-test";

import type { Locator, Page } from "@playwright/test";

const PASSPHRASE = "synthetic-review-unlock";
const SYSTEM = "합성 작업 지시 전체: 허구의 숲속 장면에서 여우와 용의 대화를 제안해 주세요.";
const USER = "합성 창작 텍스트 전체: 작은 여우가 숲속에서 길을 잃고, 용에게 오래된 도서관으로 가는 길을 묻는다.";

async function fixtureVault(): Promise<string> {
  const privacy = { policyVersion: AI_TRANSMISSION_POLICY_VERSION, confirmed: true, allowedProviders: ["synthetic-provider"], region: "global" as const };
  const connection = {
    ...EMPTY_AI_CONNECTION, id: "synthetic-review", label: "합성 OpenRouter 검증", apiKey: "synthetic-e2e-key",
    textModel: "vendor/text:free", openRouterPrivacy: privacy, openRouterFreeBillingConfirmed: true,
    apiKeys: [{ id: "key-1", label: "합성 키", apiKey: "synthetic-e2e-key", enabled: true, priority: 100, openRouterPrivacy: privacy, openRouterFreeBillingConfirmed: true }],
    models: [{ id: "text-1", label: "합성 텍스트 모델", model: "vendor/text:free", capability: "text" as const, enabled: true, priority: 100 }],
  };
  return encryptUserAiVault({
    ...EMPTY_AI_CONFIGURATION, connections: [connection], assignments: { ...EMPTY_AI_CONFIGURATION.assignments, text: connection.id },
    routing: { ...DEFAULT_USER_AI_ROUTING, mode: "manual" },
  }, PASSPHRASE);
}

/** 기존 설정 화면과 실제 텍스트 전송 함수를 사용한다. 제품·public에 테스트 진입점을 추가하지 않는다. */
async function beginTransfer(page: Page): Promise<void> {
  await page.evaluate(async ({ path, system, user }) => {
    const transport: typeof import("../apps/web/src/shared/ai/user-ai-transport") = await import(path);
    delete document.documentElement.dataset.aiTransferTestResult;
    void transport.completeUserAiTextDetailed(system, user).then(
      () => { document.documentElement.dataset.aiTransferTestResult = "completed"; },
      () => { document.documentElement.dataset.aiTransferTestResult = "blocked"; },
    );
  }, { path: "/src/shared/ai/user-ai-transport.ts", system: SYSTEM, user: USER });
  await expect(page.getByRole("dialog", { name: "이번 AI 전송 내용 확인", exact: true })).toBeVisible();
}

async function assertTouchTarget(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  const target = await control.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { height: bounds.height, width: bounds.width, hit: element.contains(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)) };
  });
  expect(target.height).toBeGreaterThanOrEqual(44);
  expect(target.width).toBeGreaterThanOrEqual(44);
  expect(target.hit).toBe(true);
}

test.use({ hasTouch: true, locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce" });

for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
  test(`${viewport.width}px에서 전체 전송 검토·취소·이번 요청 승인과 보호 본문을 검증한다`, async ({ page, baseURL }, info) => {
    test.skip(process.env.TOONSTUDIO_E2E_PREVIEW === "1", "제품 public fixture 없이 로컬 개발 서버의 실제 모듈을 검증하는 테스트예요.");
    if (!baseURL) throw new Error("로컬 테스트 주소가 필요해요.");
    const appOrigin = new URL(baseURL).origin;
    await page.setViewportSize(viewport);
    const requests: { body: Record<string, unknown>; cacheHeader: string | undefined }[] = [];
    const headers = { "access-control-allow-origin": appOrigin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, content-type, x-openrouter-cache" };
    // 모든 외부 HTTP 요청을 대역 처리하거나 중단한다. 실제 제공자·계정에 접속하지 않는다.
    await page.route((url) => ["http:", "https:"].includes(url.protocol) && url.origin !== appOrigin, async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://openrouter.ai" || url.pathname !== "/api/v1/chat/completions") return route.abort();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      expect(route.request().method()).toBe("POST");
      requests.push({ body: route.request().postDataJSON() as Record<string, unknown>, cacheHeader: route.request().headers()["x-openrouter-cache"] });
      return route.fulfill({ headers, json: { choices: [{ message: { content: "합성 창작 결과" }, finish_reason: "stop" }] } });
    });
    await page.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== appOrigin) return route.fallback();
      if (url.pathname !== "/api/studio-ai/status") return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED", message: "합성 테스트는 로그인이 필요하지 않아요." } });
      return route.fulfill({ status: 200, json: { configured: false, provider: "none", model: "", providers: [], selection: { default: "auto", order: [], fallback: false }, requiresAuth: true } });
    });
    await page.addInitScript(({ vault, vaultKey, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(vaultKey, vault);
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    }, { vault: await fixtureVault(), vaultKey: USER_AI_VAULT_KEY, origin: appOrigin });
    await page.goto("/settings/ai", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /, AI 설정 화면$/u }).click();
    await page.locator(".more-menu__item").filter({ hasText: /^고급 설정$/u }).click();
    await page.getByLabel("보관함 비밀번호 (12자 이상)").fill(PASSPHRASE);
    await page.getByRole("button", { name: "잠금 해제", exact: true }).click();
    await expect(page.getByText(/보관함 잠금을 해제했어요/u).first()).toBeVisible();

    await beginTransfer(page);
    const dialog = page.getByRole("dialog", { name: "이번 AI 전송 내용 확인", exact: true });
    const cancel = dialog.getByRole("button", { name: "전송 취소", exact: true });
    const send = dialog.getByRole("button", { name: "확인한 내용 보내기", exact: true });
    await expect(dialog.getByLabel("작업 지시 전체")).toHaveValue(SYSTEM);
    await expect(dialog.getByLabel("보낼 텍스트 전체")).toHaveValue(USER);
    await expect(dialog.getByText("synthetic-provider", { exact: true })).toBeVisible();
    await expect(dialog.getByText("vendor/text:free", { exact: true })).toBeVisible();
    await expect(dialog.getByText(AI_TRANSMISSION_POLICY_VERSION, { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    expect(requests).toHaveLength(0);
    const initialScreenshot = info.outputPath(`review-${viewport.width}-initial.png`);
    await page.screenshot({ path: initialScreenshot });
    await info.attach("review-initial", { path: initialScreenshot, contentType: "image/png" });

    for (const theme of ["light", "dark", "contrast"] as const) {
      await page.evaluate(async ({ path, preference }) => {
        const appearance: typeof import("../apps/web/src/shared/lib/theme") = await import(path);
        appearance.useTheme.getState().setPreference(preference);
      }, { path: "/src/shared/lib/theme.ts", preference: theme });
      await dialog.evaluate((element) => { element.scrollTop = 0; });
      const bounds = await dialog.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, horizontalOverflow: element.scrollWidth - element.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(viewport.width);
      expect(bounds.top).toBeGreaterThanOrEqual(0); expect(bounds.bottom).toBeLessThanOrEqual(viewport.height);
      expect(bounds.horizontalOverflow).toBeLessThanOrEqual(1); expect(bounds.pageOverflow).toBeLessThanOrEqual(1);
      const screenshot = info.outputPath(`review-${viewport.width}-${theme}.png`);
      await page.screenshot({ path: screenshot });
      await info.attach(`review-${theme}`, { path: screenshot, contentType: "image/png" });
    }
    await assertTouchTarget(cancel);
    await cancel.focus();
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    if (viewport.width === 375) await cancel.tap(); else await cancel.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-ai-transfer-test-result", "blocked");
    expect(requests).toHaveLength(0);

    await beginTransfer(page);
    await dialog.getByRole("combobox").selectOption("personal");
    await expect(dialog.getByRole("checkbox")).toBeDisabled(); await expect(send).toBeDisabled();
    await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();
    expect(requests).toHaveLength(0);

    await beginTransfer(page);
    await dialog.getByRole("combobox").selectOption("private");
    await expect(send).toBeDisabled();
    await dialog.getByRole("checkbox").check();
    await expect(send).toBeEnabled(); await assertTouchTarget(send);
    expect(requests).toHaveLength(0);
    if (viewport.width === 375) await send.tap(); else await send.click();
    await expect(page.locator("html")).toHaveAttribute("data-ai-transfer-test-result", "completed");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ cacheHeader: "false", body: { store: false, model: "vendor/text:free", provider: { data_collection: "deny", zdr: true, only: ["synthetic-provider"], allow_fallbacks: false, max_price: { prompt: 0, completion: 0, request: 0 } }, plugins: [{ id: "web", enabled: false }], messages: [{ role: "system", content: SYSTEM }, { role: "user", content: USER }] } });

    await beginTransfer(page);
    await expect(dialog.getByRole("combobox")).toHaveValue(""); await expect(dialog.getByRole("checkbox")).not.toBeChecked();
    await cancel.click(); await expect(dialog).toBeHidden();
    expect(requests).toHaveLength(1);
  });
}
