/// <reference types="node" />

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { decodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";

import { LAYERED_TEST_STATUS } from "../tests/fixtures/layered-stage";

import { expectReadableControl } from "./helpers/expect-readable-control";

const ACTOR = { id: "illustration-request-artist", name: "요청 복구 작가", email: "recovery@example.test", image: null, role: "creator" };
const TEST_KEY = "test-only-illustration-request-key";
const ACCOUNT_SCOPE = "fal:" + createHash("sha256").update(JSON.stringify([ACTOR.id, TEST_KEY])).digest("hex");
const EMPTY_LIBRARY = { ratings: {}, reads: {}, subscriptions: {}, reviews: {}, likedReviews: {}, collections: [] };
const REQUESTS = ["receipt-recover", "cancel-running", "cancel-queued", "key-boundary"] as const;
const QUEUE_BASE = "https://queue.fal.run/fal-ai/flux-lora/requests/";
const IMAGE_URL = "https://v3.fal.media/files/request-recovery-fixture.png";

async function readDownload(download: Download): Promise<Uint8Array> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error("PSD 다운로드 스트림을 읽지 못했어요.");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(await download.failure()).toBeNull();
  return new Uint8Array(Buffer.concat(chunks));
}

async function exportedDocument(page: Page, workbench: Locator) {
  const summary = workbench.locator("summary").filter({ hasText: /^내보내기$/u });
  await expect(summary).toHaveCount(1);
  if (!await summary.evaluate((node) => node.parentElement instanceof HTMLDetailsElement && node.parentElement.open)) await summary.click();
  const [download] = await Promise.all([
    page.waitForEvent("download"), workbench.getByRole("button", { name: "레이어 PSD", exact: true }).click(),
  ]);
  return decodeLayeredPsdOrPsb(await readDownload(download));
}

async function openTools(page: Page) {
  const workbench = page.locator("[data-layered-stage-workbench]");
  await expect(workbench).toBeVisible({ timeout: 120_000 });
  await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");
  await workbench.getByRole("button", { name: "작화 도구 15종", exact: true }).click();
  const panel = workbench.locator("[data-illustration-tools]");
  await expect(panel.getByRole("heading", { name: "접수된 fal 작업", exact: true })).toBeVisible();
  return { workbench, panel };
}

test("접수된 작화 요청을 새로고침 후 GET으로 복구하고 명시적 적용·원격 취소·키 경계를 유지한다", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const observations = { pageErrors: [] as string[], consoleErrors: [] as string[], forbidden: [] as string[], methods: [] as string[] };
  page.on("pageerror", (error) => observations.pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") observations.consoleErrors.push(message.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(({ actor, scope, requests, base }) => {
    sessionStorage.setItem("toonstudio-auth-session", JSON.stringify({ user: actor }));
    if (!sessionStorage.getItem("illustration-request-fixture-ready")) {
      // 초기화 인자로 키를 받지 않고 실제 인증에 쓸 수 없는 고정 fixture만 저장한다.
      sessionStorage.setItem("toonstudio_fal_api_key", "test-only-illustration-request-key");
      sessionStorage.setItem("illustration-request-fixture-ready", "1");
    }
    if (!localStorage.getItem("illustration-request-fixture-seeded")) {
      for (const requestId of requests) {
        const operationId = "operation-" + requestId;
        // 입력·원고 메타가 없는 실제 이전 v2 계약을 사용한다. 새로고침마다 상태를 덮어쓰지 않는다.
        localStorage.setItem("toonstudio:illustration:fal-receipt:" + encodeURIComponent(actor.id) + ":" + operationId, JSON.stringify({
          version: 2, actorId: actor.id, accountScope: scope, operationId, modelId: "fal-ai/flux-lora",
          fingerprint: "a".repeat(64), state: "submitted", requestId,
          statusUrl: base + requestId + "/status", responseUrl: base + requestId,
        }));
      }
      localStorage.setItem("illustration-request-fixture-seeded", "1");
    }
  }, { actor: ACTOR, scope: ACCOUNT_SCOPE, requests: REQUESTS, base: QUEUE_BASE });
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("검증용 PNG를 만들지 못했어요.");
    context.fillStyle = "#cc3366"; context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  if (!encoded) throw new Error("검증용 PNG의 인코딩 결과가 비어 있어요.");
  const imageBytes = Buffer.from(encoded, "base64");
  await page.context().route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,PUT,OPTIONS" };
    if (url.origin === "https://queue.fal.run") {
      if (method === "OPTIONS") { await route.fulfill({ status: 204, headers: cors }); return; }
      observations.methods.push(method + " " + url.pathname);
      // 실제 키가 잘못 들어오더라도 assertion 출력에 비밀값을 담지 않는다.
      expect(request.headers()["authorization"] === "Key " + TEST_KEY).toBe(true);
      if (method === "GET" && url.href === QUEUE_BASE + "receipt-recover/status") {
        await route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ status: "COMPLETED", request_id: "receipt-recover" }) }); return;
      }
      if (method === "GET" && url.href === QUEUE_BASE + "receipt-recover") {
        await route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ images: [{ url: IMAGE_URL, width: 64, height: 64, content_type: "image/png" }] }) }); return;
      }
      if (method === "PUT" && url.href === QUEUE_BASE + "cancel-running/cancel") {
        await route.fulfill({ status: 202, headers: cors, contentType: "application/json", body: JSON.stringify({ status: "CANCELLATION_REQUESTED" }) }); return;
      }
      if (method === "PUT" && url.href === QUEUE_BASE + "cancel-queued/cancel") {
        await route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ status: "OK" }) }); return;
      }
      observations.forbidden.push(method + " " + url.origin + url.pathname);
      await route.fulfill({ status: 403, headers: cors, body: "이 검증에서는 등록된 조회·취소 fixture만 허용합니다." }); return;
    }
    if (url.href === IMAGE_URL) {
      expect(method).toBe("GET");
      expect(Boolean(request.headers()["authorization"] || request.headers()["cookie"])).toBe(false);
      observations.methods.push("GET image-fixture");
      await route.fulfill({ status: 200, headers: cors, contentType: "image/png", body: imageBytes }); return;
    }
    if (url.pathname.startsWith("/api/")) {
      if (/\/(?:studio-ai|ai|training)(?:\/|$)/u.test(url.pathname) && !["GET", "HEAD"].includes(method)) {
        observations.forbidden.push(method + " " + url.pathname);
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "paid_execution_disabled_in_test" }) }); return;
      }
      let body: unknown = { items: [], projects: [], models: [], assets: [], providers: [], hasMore: false, nextCursor: null };
      if (url.pathname.endsWith("/auth/session")) body = { authenticated: true, user: ACTOR };
      else if (url.pathname.endsWith("/me")) body = { ...EMPTY_LIBRARY, profile: { ...ACTOR, avatar: null, bio: null, regionSettings: null } };
      else if (url.pathname.endsWith("/me/merge")) body = { ...EMPTY_LIBRARY, collectionIdMap: {} };
      else if (url.pathname.endsWith("/production/inbox")) body = { items: [], counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 } };
      else if (url.pathname.endsWith("/layered-stage/status")) body = { ...LAYERED_TEST_STATUS, configured: false, references: { ...LAYERED_TEST_STATUS.references, configured: false } };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }); return;
    }
    if (!local && (!["GET", "HEAD"].includes(method) || /(?:^|\.)(?:fal\.ai|fal\.run|fal\.media|huggingface\.co|replicate\.com|openai\.com)$/u.test(url.hostname))) {
      observations.forbidden.push(method + " " + url.origin + url.pathname);
      await route.fulfill({ status: 403, body: "이 검증에서는 외부 제공자를 실행하지 않습니다." }); return;
    }
    await route.continue();
  });
  const onboarding = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "나에게 맞는 작업 환경 만들기", exact: true }) });
  await page.addLocatorHandler(onboarding, async () => { await onboarding.locator('button[aria-label="나중에 설정"]').click(); });

  try {
    await page.goto("/studio/generate", { waitUntil: "domcontentloaded" });
    await openTools(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    const { workbench, panel } = await openTools(page);
    const row = (requestId: string) => panel.getByRole("listitem").filter({ hasText: "요청 ID: " + requestId });
    for (const requestId of REQUESTS) await expect(row(requestId)).toBeVisible();
    expect(observations.methods).toEqual([]);
    const before = await exportedDocument(page, workbench);
    await row("receipt-recover").getByRole("button", { name: "상태·결과 조회", exact: true }).click();
    const preview = panel.getByRole("region", { name: "작화 결과 미리보기", exact: true });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.getByRole("img", { name: "처리된 작화 결과", exact: true }).evaluate((node) =>
      node instanceof HTMLImageElement && node.complete ? [node.naturalWidth, node.naturalHeight] : [])).toEqual([64, 64]);
    const untouched = await exportedDocument(page, workbench);
    expect(untouched.layers.map((layer) => layer.id)).toEqual(before.layers.map((layer) => layer.id));
    expect(createHash("sha256").update(untouched.compositeRgba).digest("hex")).toBe(createHash("sha256").update(before.compositeRgba).digest("hex"));
    await preview.getByRole("button", { name: "원고에 레이어로 적용", exact: true }).click();
    await expect(preview.getByRole("button", { name: "레이어에 적용됨", exact: true })).toBeDisabled();
    const applied = await exportedDocument(page, workbench);
    expect(applied.layers).toHaveLength(before.layers.length + 2);
    const folders = applied.layers.filter((layer) => layer.kind === "folder" && layer.name === "복구한 fal 생성 결과");
    expect(folders).toHaveLength(1);
    const folder = folders[0];
    if (!folder) throw new Error("복구 결과의 레이어 폴더를 찾지 못했어요.");
    const rasters = applied.layers.filter((layer) => layer.kind === "raster" && layer.parentId === folder.id);
    expect(rasters).toHaveLength(1);
    expect(rasters[0]?.rgba.some((value, index, rgba) => index % 4 === 0 && value === 204 && rgba[index + 1] === 51 && rgba[index + 2] === 102 && rgba[index + 3] === 255)).toBe(true);
    await row("cancel-running").getByRole("button", { name: "제공자 작업 취소", exact: true }).click();
    await expect(row("cancel-running")).toContainText("취소 요청 접수 · 완료 미확인");
    await row("cancel-queued").getByRole("button", { name: "제공자 작업 취소", exact: true }).click();
    await expect(row("cancel-queued")).toContainText("제공자 취소 완료");
    await expect(workbench.getByRole("status", { name: "원고 저장 상태" })).toContainText("자동 저장됨");

    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport);
      expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth)).toBeLessThanOrEqual(0);
      const controls = panel.getByRole("button", { name: /상태·결과 조회|제공자 작업 취소|기기 기록 새로 읽기/u }).and(panel.locator("button:enabled"));
      for (let i = 0; i < await controls.count(); i += 1) {
        const control = controls.nth(i);
        await expectReadableControl(control);
        const bounds = await control.boundingBox();
        expect(bounds && bounds.width >= 44 && bounds.height >= 44).toBe(true);
      }
      await panel.screenshot({ path: testInfo.outputPath(`illustration-request-recovery-${viewport.width}.png`) });
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await openTools(page);
    await expect(row("cancel-running")).toContainText("취소 요청 접수 · 완료 미확인");
    await expect(row("cancel-queued")).toContainText("제공자 취소 완료");
    await row("receipt-recover").getByRole("button", { name: "상태·결과 조회", exact: true }).click();
    await expect(preview).toBeVisible();
    const boundaryQuery = row("key-boundary").getByRole("button", { name: "상태·결과 조회", exact: true });
    const boundaryCancel = row("key-boundary").getByRole("button", { name: "제공자 작업 취소", exact: true });
    await expect(boundaryQuery).toBeEnabled();
    await expect(boundaryCancel).toBeEnabled();
    const beforeKeyChange = observations.methods.length;
    await page.evaluate(() => {
      sessionStorage.setItem("toonstudio_fal_api_key", "test-only-different-key");
      window.dispatchEvent(new Event("toonstudio:fal-key-changed"));
    });
    await expect(preview).toHaveCount(0);
    await expect(row("receipt-recover")).toContainText("다른 fal 키에서 접수된 기록");
    await expect(row("receipt-recover").getByRole("button", { name: "상태·결과 조회", exact: true })).toBeDisabled();
    await expect(row("key-boundary")).toContainText("다른 fal 키에서 접수된 기록");
    await expect(boundaryQuery).toBeDisabled();
    await expect(boundaryCancel).toBeDisabled();
    expect(observations.methods.length).toBe(beforeKeyChange);
    expect(observations.methods.filter((method) => method.startsWith("POST "))).toEqual([]);
    expect(observations.methods.filter((method) => method.startsWith("PUT "))).toHaveLength(2);
    expect(observations.forbidden).toEqual([]);
    expect(observations.pageErrors).toEqual([]);
    expect(observations.consoleErrors).toEqual([]);
  } finally {
    await testInfo.attach("illustration-request-recovery-observations", { body: JSON.stringify(observations, null, 2), contentType: "application/json" });
  }
});
