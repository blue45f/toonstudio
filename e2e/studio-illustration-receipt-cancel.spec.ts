import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { LAYERED_TEST_STATUS } from "../tests/fixtures/layered-stage";

import { chooseArtworkMenu } from "./fixtures/layered-stage-menu";
import { expectReadableControl } from "./helpers/expect-readable-control";

const actor = { id: "receipt-cancel-artist", name: "복구 작가", email: "receipt@example.test", image: null, role: "creator" };
const key = "test-only-receipt-cancel-key";
const scope = "fal:" + createHash("sha256").update(JSON.stringify([actor.id, key])).digest("hex");
const requestIds = ["queued-receipt", "running-receipt", "scope-receipt"] as const;
const queue = "https://queue.fal.run/fal-ai/flux-lora/requests/";
const cancelName = "제공자 작업 취소";

test.use({ serviceWorkers: "block", locale: "ko-KR" });

test("기기 작화 영수증을 다시 열어 기존 요청만 명시적으로 취소한다", async ({ page }) => {
  const calls: string[] = [];
  const unexpectedProviderCalls: string[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.addInitScript(({ actor, key, scope, requestIds }) => {
    sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: actor }));
    sessionStorage.setItem("toonstudio_fal_api_key", key);
    for (const requestId of requestIds) {
      const operationId = "operation-" + requestId;
      const storageKey = "toonstudio:illustration:fal-receipt:" + encodeURIComponent(actor.id) + ":" + operationId;
      if (localStorage.getItem(storageKey) !== null) continue;
      localStorage.setItem(storageKey, JSON.stringify({
        version: 2, actorId: actor.id, accountScope: scope, operationId, requestId,
        modelId: "fal-ai/flux-lora/image-to-image", fingerprint: "a".repeat(64), state: "submitted",
      }));
    }
  }, { actor, key, scope, requestIds });

  await page.context().route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, PUT, OPTIONS",
    };
    if (url.origin === "https://queue.fal.run") {
      if (method === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
      calls.push(method + " " + url.href);
      expect(request.headers()["authorization"] === "Key " + key).toBe(true);
      if (method === "PUT" && url.href === queue + "queued-receipt/cancel") {
        await route.fulfill({ json: { status: "OK" }, headers: cors });
        return;
      }
      if (method === "PUT" && url.href === queue + "running-receipt/cancel") {
        await route.fulfill({ status: 202, json: { status: "CANCELLATION_REQUESTED" }, headers: cors });
        return;
      }
      if (method === "GET" && url.href === queue + "running-receipt/status") {
        await route.fulfill({ json: { status: "IN_PROGRESS" }, headers: cors });
        return;
      }
      unexpectedProviderCalls.push(method + " " + url.pathname);
      await route.fulfill({ status: 403, json: {}, headers: cors });
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      if (!["GET", "HEAD", "OPTIONS"].includes(method) && /\/(?:ai|studio-ai|region-generate|character-sheet)(?:\/|$)/u.test(url.pathname)) {
        unexpectedProviderCalls.push(method + " " + url.pathname);
        await route.fulfill({ status: 403, json: {}, headers: cors });
        return;
      }
      let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
      if (url.pathname.endsWith("/auth/session")) body = { authenticated: true, user: actor };
      else if (url.pathname.endsWith("/me")) body = { profile: actor, ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
      else if (url.pathname.endsWith("/me/merge")) body = { collectionIdMap: {} };
      else if (url.pathname.endsWith("/layered-stage/status")) body = { ...LAYERED_TEST_STATUS, configured: false };
      await route.fulfill({ json: body, headers: cors });
      return;
    }
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") await route.continue();
    else await route.abort();
  });

  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기" }) });
  await page.addLocatorHandler(onboarding, () => onboarding.getByRole("button", { name: "나중에 설정" }).click());
  await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });

  const workbench = page.locator("[data-layered-stage-workbench]");
  const togglePanel = () => chooseArtworkMenu(workbench, "기기에서 작화");
  const panel = workbench.getByRole("group", { name: "기기에서 작화" });
  const row = (requestId: string) => panel.getByRole("listitem").filter({ hasText: requestId });
  const heading = panel.getByRole("heading", { name: "접수된 LoRA 이미지" });
  await togglePanel();
  await expect(heading).toBeVisible();
  await togglePanel();
  await expect(heading).toHaveCount(0);
  await togglePanel();
  await expect(row("scope-receipt").getByRole("button", { name: cancelName })).toBeEnabled();
  expect(calls).toEqual([]);

  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    const button = row("queued-receipt").getByRole("button", { name: cancelName });
    await expectReadableControl(button);
    const bounds = await button.boundingBox();
    expect(bounds && bounds.width >= 44 && bounds.height >= 44).toBe(true);
    expect(await panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  }
  await row("queued-receipt").getByRole("button", { name: cancelName }).click();
  await expect(row("queued-receipt").getByRole("status")).toHaveText("제공자 취소 완료");
  await row("running-receipt").getByRole("button", { name: cancelName }).click();
  await expect(row("running-receipt").getByRole("status")).toHaveText("취소 요청 접수 · 완료 미확인");
  await page.reload({ waitUntil: "domcontentloaded" });
  await togglePanel();
  await expect(row("queued-receipt").getByRole("status")).toHaveText("제공자 취소 완료");
  await expect(row("running-receipt").getByRole("button", { name: cancelName })).toHaveCount(0);
  await row("running-receipt").getByRole("button", { name: /기존 결과 조회/u }).click();
  await expect(row("running-receipt").getByRole("button", { name: /기존 결과 조회/u })).toBeEnabled();
  await expect(row("running-receipt").getByRole("status")).toHaveText("취소 요청 접수 · 완료 미확인");

  await page.evaluate(() => {
    sessionStorage.setItem("toonstudio_fal_api_key", "test-only-other-scope-key");
    window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
  });
  await expect(heading).toHaveCount(0);
  expect(calls).toEqual([
    "PUT " + queue + "queued-receipt/cancel",
    "PUT " + queue + "running-receipt/cancel",
    "GET " + queue + "running-receipt/status",
  ]);
  expect(unexpectedProviderCalls).toEqual([]);
  expect(pageErrors).toEqual([]);
});
